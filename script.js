// ==================== GLOBAL VARIABLES ====================
let currentUser = null;
let captchaValid = false;
let captchaNum1 = 0, captchaNum2 = 0;

// Konfigurasi (isi dengan data Anda)
let RUMAHOTP_API_KEY = "rk-dev-SWxkkP1id4iUdfOINRukt4NUWbeDtQ0C";
let TELEGRAM_BOT_TOKEN = "8472283598:AAEoXPddkcKdK2CZkm6EEntAgEorl04JOmc";
let TELEGRAM_CHAT_ID = "7355538049";
let WHATSAPP_NUMBER = "6281234567890";
let TELEGRAM_USERNAME = "farinadmin";

// Data untuk beli OTP
let services = [];
let selectedService = null;
let countries = [];
let selectedCountry = null;
let operators = [];
let selectedOperator = null;
let currentOrder = null;
let orderPollInterval = null;

// Data untuk deposit
let currentDeposit = null;
let depositPollInterval = null;

// ==================== HELPER FUNCTIONS ====================
function saveUser(user) {
    localStorage.setItem('farin_user', JSON.stringify(user));
    currentUser = user;
    // Update saldo di localStorage users juga
    let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
    const idx = users.findIndex(u => u.id === user.id);
    if (idx !== -1) {
        users[idx].balance = user.balance;
        localStorage.setItem('farin_users', JSON.stringify(users));
    }
}

function loadUser() {
    const data = localStorage.getItem('farin_user');
    if (data) {
        currentUser = JSON.parse(data);
        return true;
    }
    return false;
}

function logout() {
    if (orderPollInterval) clearInterval(orderPollInterval);
    if (depositPollInterval) clearInterval(depositPollInterval);
    localStorage.removeItem('farin_user');
    currentUser = null;
    window.location.href = 'index.html';
}

function updateDashboardUI() {
    if (!currentUser) return;
    const balanceElem = document.getElementById('dashboardBalance');
    if (balanceElem) balanceElem.innerText = `Rp ${currentUser.balance.toLocaleString()}`;
    const usernameElem = document.getElementById('dashboardUsername');
    if (usernameElem) usernameElem.innerText = `Selamat datang, ${currentUser.username}!`;
}

// ==================== API CALLS ====================
async function callRumahOTP(endpoint, method = 'GET', body = null) {
    if (!RUMAHOTP_API_KEY) {
        const key = prompt('Masukkan API Key RumahOTP (dapatkan dari dashboard rumahotp.io):', RUMAHOTP_API_KEY);
        if (key) RUMAHOTP_API_KEY = key;
        else throw new Error('API Key diperlukan');
    }
    const url = `https://www.rumahotp.io/api/${endpoint}`;
    const headers = { 'x-apikey': RUMAHOTP_API_KEY, 'Accept': 'application/json' };
    const options = { method, headers };
    if (body && method !== 'GET') {
        options.body = JSON.stringify(body);
        headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(url, options);
    const json = await res.json();
    if (!json.success) throw new Error(json.message || 'Gagal');
    return json.data;
}

async function sendTelegram(message) {
    if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
    const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
    try {
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: message })
        });
    } catch (e) { console.error('Telegram error', e); }
}

// ==================== AUTH & CAPTCHA ====================
function generateCaptcha() {
    captchaNum1 = Math.floor(Math.random() * 10) + 1;
    captchaNum2 = Math.floor(Math.random() * 10) + 1;
    const qElem = document.getElementById('captchaQuestion');
    if (qElem) qElem.innerText = `${captchaNum1} + ${captchaNum2} = ?`;
    captchaValid = false;
    const submitBtn = document.getElementById('authSubmitBtn');
    if (submitBtn) submitBtn.disabled = true;
}

function verifyCaptcha() {
    const answer = parseInt(document.getElementById('captchaAnswer').value);
    if (answer === captchaNum1 + captchaNum2) {
        captchaValid = true;
        document.getElementById('authSubmitBtn').disabled = false;
        document.getElementById('authError').innerText = '';
    } else {
        captchaValid = false;
        document.getElementById('authSubmitBtn').disabled = true;
        document.getElementById('authError').innerText = 'Captcha salah, coba lagi';
        generateCaptcha();
        document.getElementById('captchaAnswer').value = '';
    }
}

async function handleAuth(action, username, password) {
    if (action === 'register') {
        let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
        if (users.find(u => u.username === username)) {
            document.getElementById('authError').innerText = 'Username sudah digunakan';
            return false;
        }
        const newUser = {
            id: Date.now().toString(),
            username,
            password: btoa(password),
            balance: 0,
            transactions: []
        };
        users.push(newUser);
        localStorage.setItem('farin_users', JSON.stringify(users));
        saveUser({ id: newUser.id, username: newUser.username, balance: 0 });
        await sendTelegram(`🆕 Pendaftaran baru: ${username} bergabung.`);
        return true;
    } else if (action === 'login') {
        let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
        const user = users.find(u => u.username === username && btoa(password) === u.password);
        if (!user) {
            document.getElementById('authError').innerText = 'Username atau password salah';
            return false;
        }
        saveUser({ id: user.id, username: user.username, balance: user.balance });
        return true;
    }
    return false;
}

// ==================== BELI OTP ====================
async function loadServices() {
    try {
        services = await callRumahOTP('v2/services');
        const select = document.getElementById('serviceSelect');
        if (select) {
            select.innerHTML = '<option value="">Pilih Layanan</option>';
            services.forEach(s => {
                const option = document.createElement('option');
                option.value = s.service_code;
                option.innerText = `${s.service_name} - Rp ${(s.price + 1000).toLocaleString()}`;
                select.appendChild(option);
            });
        }
    } catch (err) {
        alert('Gagal ambil layanan: ' + err.message);
    }
}

async function onServiceChange(serviceCode) {
    selectedService = services.find(s => s.service_code == serviceCode);
    if (!selectedService) return;
    countries = await callRumahOTP(`v2/countries?service_id=${serviceCode}`);
    const countrySelect = document.getElementById('countrySelect');
    countrySelect.style.display = 'block';
    countrySelect.innerHTML = '<option value="">Pilih Negara</option>';
    countries.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.number_id;
        opt.innerText = `${c.name} - Rp ${c.pricelist[0].price_format}`;
        countrySelect.appendChild(opt);
    });
    document.getElementById('operatorSelect').style.display = 'none';
    document.getElementById('orderBtn').style.display = 'none';
}

async function onCountryChange(numberId) {
    selectedCountry = countries.find(c => c.number_id == numberId);
    if (!selectedCountry) return;
    const providerId = selectedCountry.pricelist[0].provider_id;
    operators = await callRumahOTP(`v2/operators?country=${selectedCountry.name}&provider_id=${providerId}`);
    const operatorSelect = document.getElementById('operatorSelect');
    operatorSelect.style.display = 'block';
    operatorSelect.innerHTML = '<option value="">Pilih Operator</option>';
    operators.forEach(o => {
        const opt = document.createElement('option');
        opt.value = o.id;
        opt.innerText = o.name;
        operatorSelect.appendChild(opt);
    });
    document.getElementById('orderBtn').style.display = 'none';
}

function onOperatorChange(operatorId) {
    selectedOperator = operators.find(o => o.id == operatorId);
    if (selectedOperator) {
        document.getElementById('orderBtn').style.display = 'block';
    }
}

async function placeOrder() {
    if (!currentUser) { alert('Login dulu'); return; }
    const price = selectedCountry.pricelist[0].price;
    const ourPrice = price + 1000;
    if (currentUser.balance < ourPrice) {
        alert('Saldo tidak cukup');
        return;
    }
    try {
        const orderResult = await callRumahOTP(`v2/orders?number_id=${selectedCountry.number_id}&provider_id=${selectedCountry.pricelist[0].provider_id}&operator_id=${selectedOperator.id}`, 'POST');
        // Kurangi saldo
        currentUser.balance -= ourPrice;
        saveUser(currentUser);
        updateDashboardUI();

        // Simpan order
        currentOrder = {
            orderId: orderResult.order_id,
            ourPrice,
            createdAt: new Date().toISOString(),
            status: 'waiting'
        };
        localStorage.setItem('currentOrder', JSON.stringify(currentOrder));

        document.getElementById('orderStatus').innerHTML = `<p>Order ID: ${orderResult.order_id}<br>Menunggu OTP (maks 17 menit)...</p>`;
        document.getElementById('cancelOrderBtn').style.display = 'block';

        // Catat transaksi
        let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
        const idx = users.findIndex(u => u.id === currentUser.id);
        if (idx !== -1) {
            users[idx].transactions = users[idx].transactions || [];
            users[idx].transactions.push({
                type: 'purchase',
                amount: ourPrice,
                status: 'pending',
                orderId: orderResult.order_id,
                date: new Date().toISOString()
            });
            localStorage.setItem('farin_users', JSON.stringify(users));
        }

        await sendTelegram(`🛒 Pembelian OTP oleh ${currentUser.username}\nLayanan: ${selectedService.service_name}\nHarga: Rp ${ourPrice}\nOrder ID: ${orderResult.order_id}`);

        // Polling status
        pollOrderStatus(orderResult.order_id);
    } catch (err) {
        alert('Gagal order: ' + err.message);
    }
}

async function pollOrderStatus(orderId) {
    if (orderPollInterval) clearInterval(orderPollInterval);
    let attempts = 0;
    const maxAttempts = 102; // 17 menit
    orderPollInterval = setInterval(async () => {
        attempts++;
        try {
            const statusData = await callRumahOTP(`v1/orders/get_status?order_id=${orderId}`);
            if (statusData.status === 'completed') {
                clearInterval(orderPollInterval);
                document.getElementById('orderStatus').innerHTML += `<p>✅ OTP: ${statusData.otp_code}</p>`;
                document.getElementById('cancelOrderBtn').style.display = 'none';
                // Update transaksi
                let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
                const idx = users.findIndex(u => u.id === currentUser.id);
                if (idx !== -1) {
                    const txn = users[idx].transactions.find(t => t.orderId === orderId);
                    if (txn) {
                        txn.status = 'success';
                        txn.otp = statusData.otp_code;
                    }
                    localStorage.setItem('farin_users', JSON.stringify(users));
                }
                currentOrder = null;
                localStorage.removeItem('currentOrder');
                await sendTelegram(`✅ Order OTP sukses: ${orderId} - OTP: ${statusData.otp_code}`);
            } else if (statusData.status === 'canceled') {
                clearInterval(orderPollInterval);
                // Refund saldo
                currentUser.balance += currentOrder.ourPrice;
                saveUser(currentUser);
                updateDashboardUI();
                document.getElementById('orderStatus').innerHTML += `<p>❌ Order dibatalkan, saldo dikembalikan.</p>`;
                document.getElementById('cancelOrderBtn').style.display = 'none';
                // Update transaksi
                let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
                const idx = users.findIndex(u => u.id === currentUser.id);
                if (idx !== -1) {
                    const txn = users[idx].transactions.find(t => t.orderId === orderId);
                    if (txn) txn.status = 'canceled';
                    localStorage.setItem('farin_users', JSON.stringify(users));
                }
                currentOrder = null;
                localStorage.removeItem('currentOrder');
            }
        } catch (err) { console.error(err); }
        if (attempts >= maxAttempts) {
            clearInterval(orderPollInterval);
            document.getElementById('orderStatus').innerHTML += `<p>⏰ Waktu habis, order kadaluarsa. Saldo tidak dikembalikan (sesuai aturan rumahotp).</p>`;
            document.getElementById('cancelOrderBtn').style.display = 'none';
            currentOrder = null;
            localStorage.removeItem('currentOrder');
        }
    }, 10000);
}

async function cancelOrderManual() {
    if (!currentOrder) return;
    const createdAt = new Date(currentOrder.createdAt);
    const diffMinutes = (new Date() - createdAt) / 60000;
    if (diffMinutes < 5) {
        alert(`Harap tunggu ${Math.ceil(5 - diffMinutes)} menit lagi sebelum membatalkan`);
        return;
    }
    try {
        await callRumahOTP(`v1/orders/set_status?order_id=${currentOrder.orderId}&status=cancel`, 'POST');
        // Refund saldo
        currentUser.balance += currentOrder.ourPrice;
        saveUser(currentUser);
        updateDashboardUI();
        alert('Order dibatalkan, saldo dikembalikan');
        document.getElementById('orderStatus').innerHTML = '';
        document.getElementById('cancelOrderBtn').style.display = 'none';
        // Update transaksi
        let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
        const idx = users.findIndex(u => u.id === currentUser.id);
        if (idx !== -1) {
            const txn = users[idx].transactions.find(t => t.orderId === currentOrder.orderId);
            if (txn) txn.status = 'canceled_by_user';
            localStorage.setItem('farin_users', JSON.stringify(users));
        }
        currentOrder = null;
        localStorage.removeItem('currentOrder');
        await sendTelegram(`❌ Order dibatalkan oleh user: ${currentOrder.orderId}`);
    } catch (err) {
        alert('Gagal batalkan order: ' + err.message);
    }
}

// ==================== DEPOSIT QRIS ====================
async function createDeposit() {
    if (!currentUser) return;
    let amount = parseInt(document.getElementById('depositAmount').value);
    if (isNaN(amount) || amount < 10000) {
        alert('Minimal deposit Rp 10.000');
        return;
    }
    const adminFee = Math.ceil(amount * 0.2);
    const totalPayment = amount + adminFee;
    try {
        const depositResult = await callRumahOTP(`v1/deposit/create?amount=${totalPayment}&payment_id=qris`, 'POST');
        currentDeposit = {
            depositId: depositResult.id,
            requestedAmount: amount,
            totalPayment,
            adminFee,
            qrCode: depositResult.qr_code,
            createdAt: new Date().toISOString()
        };
        localStorage.setItem('currentDeposit', JSON.stringify(currentDeposit));
        const infoDiv = document.getElementById('depositInfo');
        infoDiv.innerHTML = `
            <img src="${depositResult.qr_code}" class="qr-img" alt="QRIS">
            <p>Total bayar: Rp ${totalPayment.toLocaleString()}</p>
            <p>Saldo masuk: Rp ${amount.toLocaleString()}</p>
            <p>Biaya admin: Rp ${adminFee.toLocaleString()}</p>
            <p class="text-small">QRIS kadaluarsa 17 menit</p>
        `;
        document.getElementById('cancelDepositBtn').style.display = 'block';
        // Catat transaksi deposit pending
        let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
        const idx = users.findIndex(u => u.id === currentUser.id);
        if (idx !== -1) {
            users[idx].transactions = users[idx].transactions || [];
            users[idx].transactions.push({
                type: 'deposit',
                amount: amount,
                totalPayment: totalPayment,
                status: 'pending',
                depositId: depositResult.id,
                date: new Date().toISOString()
            });
            localStorage.setItem('farin_users', JSON.stringify(users));
        }
        await sendTelegram(`💸 Permintaan deposit: ${currentUser.username} sebesar Rp ${amount} (total bayar Rp ${totalPayment})`);
        pollDepositStatus(depositResult.id);
    } catch (err) {
        alert('Gagal buat deposit: ' + err.message);
    }
}

async function pollDepositStatus(depositId) {
    if (depositPollInterval) clearInterval(depositPollInterval);
    let attempts = 0;
    const maxAttempts = 102;
    depositPollInterval = setInterval(async () => {
        attempts++;
        try {
            const statusData = await callRumahOTP(`v1/deposit/get_status?deposit_id=${depositId}`);
            if (statusData.status === 'success') {
                clearInterval(depositPollInterval);
                currentUser.balance += currentDeposit.requestedAmount;
                saveUser(currentUser);
                updateDashboardUI();
                document.getElementById('depositInfo').innerHTML += `<p>✅ Deposit berhasil! Saldo bertambah Rp ${currentDeposit.requestedAmount.toLocaleString()}</p>`;
                document.getElementById('cancelDepositBtn').style.display = 'none';
                // Update transaksi
                let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
                const idx = users.findIndex(u => u.id === currentUser.id);
                if (idx !== -1) {
                    const txn = users[idx].transactions.find(t => t.depositId === depositId);
                    if (txn) txn.status = 'success';
                    localStorage.setItem('farin_users', JSON.stringify(users));
                }
                await sendTelegram(`✅ Deposit sukses: ${currentUser.username} +Rp ${currentDeposit.requestedAmount}`);
                currentDeposit = null;
                localStorage.removeItem('currentDeposit');
            } else if (statusData.status === 'cancel') {
                clearInterval(depositPollInterval);
                document.getElementById('depositInfo').innerHTML += `<p>❌ Deposit dibatalkan.</p>`;
                document.getElementById('cancelDepositBtn').style.display = 'none';
                // Update transaksi
                let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
                const idx = users.findIndex(u => u.id === currentUser.id);
                if (idx !== -1) {
                    const txn = users[idx].transactions.find(t => t.depositId === depositId);
                    if (txn) txn.status = 'canceled';
                    localStorage.setItem('farin_users', JSON.stringify(users));
                }
                currentDeposit = null;
                localStorage.removeItem('currentDeposit');
            }
        } catch (err) {}
        if (attempts >= maxAttempts) {
            clearInterval(depositPollInterval);
            document.getElementById('depositInfo').innerHTML += `<p>⏰ Deposit kadaluarsa.</p>`;
            document.getElementById('cancelDepositBtn').style.display = 'none';
            currentDeposit = null;
            localStorage.removeItem('currentDeposit');
        }
    }, 10000);
}

async function cancelDepositManual() {
    if (!currentDeposit) return;
    const createdAt = new Date(currentDeposit.createdAt);
    const diffMinutes = (new Date() - createdAt) / 60000;
    if (diffMinutes < 5) {
        alert(`Harap tunggu ${Math.ceil(5 - diffMinutes)} menit lagi sebelum membatalkan`);
        return;
    }
    try {
        await callRumahOTP(`v1/deposit/cancel?deposit_id=${currentDeposit.depositId}`, 'POST');
        alert('Deposit dibatalkan');
        document.getElementById('depositInfo').innerHTML = '';
        document.getElementById('cancelDepositBtn').style.display = 'none';
        // Update transaksi
        let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
        const idx = users.findIndex(u => u.id === currentUser.id);
        if (idx !== -1) {
            const txn = users[idx].transactions.find(t => t.depositId === currentDeposit.depositId);
            if (txn) txn.status = 'canceled_by_user';
            localStorage.setItem('farin_users', JSON.stringify(users));
        }
        currentDeposit = null;
        localStorage.removeItem('currentDeposit');
        await sendTelegram(`❌ Deposit dibatalkan oleh user: ${currentDeposit.depositId}`);
    } catch (err) {
        alert('Gagal batalkan deposit: ' + err.message);
    }
}

// ==================== PROFIL & ACTIVITY ====================
function loadProfilPage() {
    if (!currentUser) return;
    document.getElementById('profileUsername').innerText = currentUser.username;
    document.getElementById('profileBalance').innerText = `Rp ${currentUser.balance.toLocaleString()}`;
    document.getElementById('profileUserId').innerText = currentUser.id;
}

async function changePassword() {
    const newPass = document.getElementById('newPassword').value;
    if (!newPass) return alert('Masukkan password baru');
    let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
    const idx = users.findIndex(u => u.id === currentUser.id);
    if (idx !== -1) {
        users[idx].password = btoa(newPass);
        localStorage.setItem('farin_users', JSON.stringify(users));
        document.getElementById('passwordMsg').innerText = 'Password berhasil diubah';
        setTimeout(() => document.getElementById('passwordMsg').innerText = '', 3000);
    }
}

function loadActivityPage() {
    if (!currentUser) return;
    let users = JSON.parse(localStorage.getItem('farin_users') || '[]');
    const user = users.find(u => u.id === currentUser.id);
    const transactions = user?.transactions || [];
    const container = document.getElementById('activityContainer');
    if (!container) return;
    container.innerHTML = '<h3>Riwayat Transaksi</h3>';
    if (transactions.length === 0) {
        container.innerHTML += '<p>Belum ada transaksi</p>';
        return;
    }
    // Urutkan dari terbaru
    transactions.sort((a,b) => new Date(b.date) - new Date(a.date));
    transactions.forEach(t => {
        const div = document.createElement('div');
        div.className = 'card';
        let typeText = t.type === 'purchase' ? '🛒 Pembelian OTP' : '💰 Deposit';
        let amountText = t.type === 'purchase' ? `Harga: Rp ${t.amount.toLocaleString()}` : `Jumlah deposit: Rp ${t.amount.toLocaleString()}`;
        if (t.totalPayment) amountText += `<br>Total dibayar: Rp ${t.totalPayment.toLocaleString()}`;
        div.innerHTML = `
            <p><strong>${new Date(t.date).toLocaleString()}</strong></p>
            <p>${typeText}</p>
            <p>${amountText}</p>
            <p>Status: ${t.status}</p>
            ${t.otp ? `<p>OTP: ${t.otp}</p>` : ''}
        `;
        container.appendChild(div);
    });
}

// ==================== SIDEBAR & NAVIGATION ====================
function initSidebar() {
    const menuBtn = document.getElementById('menuBtn');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('overlay');
    const closeBtn = document.getElementById('closeSidebar');
    if (menuBtn) {
        menuBtn.onclick = () => {
            sidebar.classList.add('open');
            overlay.classList.add('show');
        };
    }
    if (closeBtn) {
        closeBtn.onclick = () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('show');
        };
    }
    if (overlay) {
        overlay.onclick = () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('show');
        };
    }
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) logoutBtn.onclick = () => logout();
}

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', () => {
    const loggedIn = loadUser();
    const path = window.location.pathname.split('/').pop();

    // Set CS links
    const waLink = document.getElementById('waLink');
    const tgLink = document.getElementById('tgLink');
    if (waLink) waLink.href = `https://wa.me/${WHATSAPP_NUMBER}`;
    if (tgLink) tgLink.href = `https://t.me/${TELEGRAM_USERNAME}`;

    // Floating CS toggle
    const csBtn = document.getElementById('csBtn');
    const csPopup = document.getElementById('csPopup');
    if (csBtn) {
        csBtn.onclick = (e) => {
            e.stopPropagation();
            csPopup.style.display = csPopup.style.display === 'block' ? 'none' : 'block';
        };
        document.addEventListener('click', () => {
            csPopup.style.display = 'none';
        });
    }

    // Halaman index.html (welcome/login/dashboard)
    if (path === '' || path === 'index.html') {
        if (loggedIn) {
            showPage('dashboardPage');
            updateDashboardUI();
            initSidebar();
            const beliBtn = document.getElementById('dashboardBeliBtn');
            const depositBtn = document.getElementById('dashboardDepositBtn');
            if (beliBtn) beliBtn.onclick = () => window.location.href = 'beli.html';
            if (depositBtn) depositBtn.onclick = () => window.location.href = 'deposit.html';
        } else {
            showPage('welcomePage');
            document.getElementById('toLoginBtn').onclick = () => showPage('loginPage');
            // Login/Register logic
            const loginTab = document.getElementById('loginTab');
            const registerTab = document.getElementById('registerTab');
            const authForm = document.getElementById('authForm');
            const authSubmitBtn = document.getElementById('authSubmitBtn');
            const verifyBtn = document.getElementById('verifyCaptchaBtn');
            generateCaptcha();
            verifyBtn.onclick = verifyCaptcha;
            let authMode = 'login';
            loginTab.onclick = () => {
                authMode = 'login';
                loginTab.classList.add('active');
                registerTab.classList.remove('active');
                authSubmitBtn.innerText = 'Masuk';
                generateCaptcha();
                authSubmitBtn.disabled = true;
            };
            registerTab.onclick = () => {
                authMode = 'register';
                registerTab.classList.add('active');
                loginTab.classList.remove('active');
                authSubmitBtn.innerText = 'Daftar';
                captchaValid = true;
                authSubmitBtn.disabled = false;
            };
            authForm.onsubmit = async (e) => {
                e.preventDefault();
                const username = document.getElementById('username').value;
                const password = document.getElementById('password').value;
                const success = await handleAuth(authMode, username, password);
                if (success) window.location.reload();
            };
        }
    }
    // Halaman beli.html
    else if (path === 'beli.html') {
        if (!loggedIn) { window.location.href = 'index.html'; return; }
        initSidebar();
        loadServices();
        document.getElementById('serviceSelect').onchange = (e) => onServiceChange(e.target.value);
        document.getElementById('countrySelect').onchange = (e) => onCountryChange(e.target.value);
        document.getElementById('operatorSelect').onchange = (e) => onOperatorChange(e.target.value);
        document.getElementById('orderBtn').onclick = placeOrder;
        document.getElementById('cancelOrderBtn').onclick = cancelOrderManual;
        const savedOrder = localStorage.getItem('currentOrder');
        if (savedOrder) {
            currentOrder = JSON.parse(savedOrder);
            document.getElementById('orderStatus').innerHTML = `<p>Order ID: ${currentOrder.orderId}<br>Menunggu OTP...</p>`;
            document.getElementById('cancelOrderBtn').style.display = 'block';
        }
    }
    // Halaman deposit.html
    else if (path === 'deposit.html') {
        if (!loggedIn) { window.location.href = 'index.html'; return; }
        initSidebar();
        document.getElementById('currentBalanceDeposit').innerText = `Rp ${currentUser.balance.toLocaleString()}`;
        document.getElementById('createDepositBtn').onclick = createDeposit;
        document.getElementById('cancelDepositBtn').onclick = cancelDepositManual;
        const savedDeposit = localStorage.getItem('currentDeposit');
        if (savedDeposit) {
            currentDeposit = JSON.parse(savedDeposit);
            document.getElementById('depositInfo').innerHTML = `<img src="${currentDeposit.qrCode}" class="qr-img"><p>Total bayar: Rp ${currentDeposit.totalPayment.toLocaleString()}</p><p>Menunggu pembayaran...</p>`;
            document.getElementById('cancelDepositBtn').style.display = 'block';
        }
    }
    // Halaman profil.html
    else if (path === 'profil.html') {
        if (!loggedIn) { window.location.href = 'index.html'; return; }
        initSidebar();
        loadProfilPage();
        document.getElementById('changePasswordBtn').onclick = changePassword;
    }
    // Halaman activity.html
    else if (path === 'activity.html') {
        if (!loggedIn) { window.location.href = 'index.html'; return; }
        initSidebar();
        loadActivityPage();
    }
});

function showPage(pageId) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const page = document.getElementById(pageId);
    if (page) page.classList.add('active');
}