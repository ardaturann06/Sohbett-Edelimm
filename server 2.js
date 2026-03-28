// 1. Gerekli modülleri dahil et
const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');
const fs = require('fs');
const base64Img = require('base64-img'); // Base64 resimleri kaydetmek için
const os = require('os');
const speakeasy = require('speakeasy');
const qrcode = require('qrcode');
const multer = require('multer');
let nodemailer;
try {
    nodemailer = require('nodemailer');
} catch (e) {
    console.log('UYARI: Nodemailer yüklü değil. E-posta gönderilemeyecek. Yüklemek için: npm install nodemailer');
}

// E-posta Gönderici Ayarları (Gmail Örneği)
// DİKKAT: Gmail kullanıyorsanız normal şifreniz çalışmaz. "Uygulama Şifresi" oluşturmalısınız.
// https://myaccount.google.com/apppasswords adresinden 16 haneli şifre alıp aşağıya yazın.
const ENABLE_EMAIL = true; // E-posta özelliğini kapatmak için bunu false yapın
const emailUser = 'sohbettedelimm@gmail.com'; // E-posta adresiniz
const emailPass = 'ocwulshugsfywpiu'; // 16 haneli Uygulama Şifresi (Boşluksuz ve güncel olmalı)

let transporter = null;

if (ENABLE_EMAIL && nodemailer) {
    try {
        transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: emailUser,
                pass: emailPass
            }
        });

        transporter.verify((error, success) => {
            if (error) {
                console.error('E-posta bağlantı hatası (Şifre veya e-posta yanlış olabilir):', error.message);
                transporter = null; // Hata varsa e-posta gönderimini devre dışı bırak
            } else {
                console.log('E-posta sunucusu mesaj göndermeye hazır.');
            }
        });
    } catch (e) {
        console.error('E-posta servisi başlatılamadı:', e.message);
    }
}

// 2. Sunucu ve port ayarları
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*", // Mobil uygulama ve farklı kaynaklardan erişim için
        methods: ["GET", "POST"]
    },
    maxHttpBufferSize: 10e6 // 10MB - galeri fotoğrafları için
});
const PORT = 3001;
const SERVER_SESSION_ID = Date.now().toString();

// 3. Middleware'ler
app.use(express.json()); // JSON body'lerini parse etmek için
app.use(express.urlencoded({ extended: true })); // URL-encoded body'leri parse etmek için
app.use(express.static(__dirname)); // Statik dosyaları (html, css, js) sunmak için
app.use('/uploads', express.static(path.join(__dirname, 'uploads'))); // Yüklenen dosyaları sunmak için

// 4. Veri saklama (Basit JSON dosyası)
const USERS_FILE = path.join(__dirname, 'users.json');
const MESSAGES_FILE = path.join(__dirname, 'messages.json');
const PROFILES_FILE = path.join(__dirname, 'profiles.json');
const GROUPS_FILE = path.join(__dirname, 'groups.json');
const FRIENDS_FILE = path.join(__dirname, 'friends.json');
const SETTINGS_FILE = path.join(__dirname, 'server-settings.json');
let users = {};
let userProfiles = {}; // { username: { avatar: 'url', about: 'text', lastSeen: timestamp, privacy: {} } }
const GALLERY_FILE = path.join(__dirname, 'gallery.json'); // Galeri verilerini saklamak için
const EVENTS_FILE = path.join(__dirname, 'events.json');   // Etkinlik takvimi
let siteEvents = []; // [{ id, title, desc, date, time, location, maxAttendees, attendees, createdBy, createdAt, color }]
let messageHistory = {}; // { 'user1-user2': [messages], 'group-id': [messages] }
let groups = {}; // { 'group-id': { id, name, members, createdBy, avatar } }
let friendsData = {}; // { username: { friends: [], requests: [], sent: [] } }
let serverSettings = { 
    maintenanceMode: false, 
    allowRegistration: true, 
    maxFileSizeMB: 50,
    siteDesign: { title: 'WhatsApp Web', headerColor: '#00a884', backgroundColor: '#d1d7db' },
    customRoles: {}, // { 'RoleName': { permissions: {canBan: true}, color: '#...' } }
    customPanels: [],
    customShortcuts: [],
    allowedCustomPageUsers: [], // Özel sayfayı görebilecek kullanıcılar
    specialDays: [ // Varsayılan Özel Günler
        { day: 1, month: 1, theme: '#d32f2f', name: 'Mutlu Yıllar!', showFlag: false },
        { day: 14, month: 2, theme: '#e91e63', name: 'Sevgililer Günü', showFlag: false },
        { day: 23, month: 4, theme: '#e30a17', name: '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı', showFlag: true },
        { day: 19, month: 5, theme: '#e30a17', name: '19 Mayıs Atatürk\'ü Anma, Gençlik ve Spor Bayramı', showFlag: true },
        { day: 15, month: 7, theme: '#e30a17', name: '15 Temmuz Demokrasi ve Milli Birlik Günü', showFlag: true },
        { day: 30, month: 8, theme: '#e30a17', name: '30 Ağustos Zafer Bayramı', showFlag: true },
        { day: 29, month: 10, theme: '#e30a17', name: '29 Ekim Cumhuriyet Bayramı', showFlag: true },
        { day: 10, month: 11, theme: '#212121', name: '10 Kasım Atatürk\'ü Anma Günü', showFlag: true }
    ],
    customPageData: { // Varsayılan Özel Sayfa Verileri
        todos: [],
        title: 'Özel Sayfa',
        defaultCity: 'Istanbul',
        weatherCities: ['Istanbul', 'Ankara', 'Izmir'],
        themeColor: '#00a884',
        bgColor: '#f8f9fa',
        fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
        showTodo: true,
        showWeather: true,
        showYoutube: true,
        showCountdown: true,
        showNotes: true,
        showCurrency: true,
        showCalculator: true,
        showPomodoro: true,
        countdowns: [], // { id, title, date }
        countdownEndMessage: 'Süre Doldu! 🎉',
        countdownTitleColor: '#00a884',
        countdownLabelColor: '#667781',
        countdownBgColor: '#f0f2f5',
        fontColor: '#111b21',
	    galleryImages: [],  // Fotoğraf galerisi için resim listesi
        youtubeVideoId: '',
        instagramPostUrl: '',
        showInstagram: true
    },
    automations: {
        scheduled: [], // [{ id, message, channel, runAt, repeat, active, createdBy }]
        modRules: {
            enabled: false,
            badWordFilter: false, badWords: [],
            spamProtection: false, spamLimit: 5, spamWindow: 10,
            capsFilter: false, capsThreshold: 80,
            linkFilter: false, maxLength: 0
        }
    }
};
let systemLogs = [];
const MAX_LOGS = 200;
let qrLoginSessions = {}; // QR Giriş oturumlarını saklamak için
let logStreamingSockets = new Set(); // Founder panel log stream
let spamTracker = {}; // { username: [timestamps] } — oto-moderasyon spam kontrolü
let botLog = []; // Bot işlem geçmişi

// Ekip Paneli verileri
let staffChannels = {
    genel:   { label: 'Genel',   icon: 'fa-hashtag',  messages: [] },
    duyuru:  { label: 'Duyuru',  icon: 'fa-bullhorn', messages: [] },
    teknik:  { label: 'Teknik',  icon: 'fa-wrench',   messages: [] }
};
let staffChatHistory = staffChannels.genel.messages; // geriye uyumluluk
let staffNewsList = [];    // duyurular
let staffTodoList = [];    // görevler
let staffPolls    = [];    // anketler

function autoMod(text, username) {
    const rules = serverSettings.automations?.modRules;
    if (!rules || !rules.enabled) return null;
    if (rules.maxLength > 0 && text.length > rules.maxLength)
        return { reason: `Mesaj çok uzun (max ${rules.maxLength} karakter)` };
    if (rules.badWordFilter && rules.badWords.length > 0) {
        const lower = text.toLowerCase();
        const found = rules.badWords.find(w => w && lower.includes(w.toLowerCase()));
        if (found) return { reason: 'Yasaklı kelime içeriyor' };
    }
    if (rules.capsFilter) {
        const letters = text.replace(/[^a-zA-ZğüşıöçĞÜŞİÖÇ]/g, '');
        if (letters.length > 5) {
            const caps = letters.replace(/[^A-ZĞÜŞİÖÇ]/g, '').length;
            if ((caps / letters.length) * 100 >= (rules.capsThreshold || 80))
                return { reason: 'Aşırı büyük harf kullanımı' };
        }
    }
    if (rules.linkFilter && /https?:\/\/|www\./i.test(text))
        return { reason: 'Link paylaşımı yasak' };
    if (rules.spamProtection) {
        const now = Date.now();
        const limit = rules.spamLimit || 5;
        const win = (rules.spamWindow || 10) * 1000;
        if (!spamTracker[username]) spamTracker[username] = [];
        spamTracker[username] = spamTracker[username].filter(t => now - t < win);
        spamTracker[username].push(now);
        if (spamTracker[username].length > limit)
            return { reason: 'Spam koruması: Çok hızlı mesaj gönderiyorsunuz' };
    }
    return null;
}

function addBotLog(msg) {
    botLog.unshift({ time: new Date().toISOString(), message: msg });
    if (botLog.length > 200) botLog.pop();
}

function addLog(level, message) {
    const logEntry = {
        timestamp: new Date().toISOString(), // Use ISO string for consistency
        level, // e.g., 'INFO', 'WARN', 'ERROR'
        message
    };
    systemLogs.unshift(logEntry); // Add to the beginning
    if (systemLogs.length > MAX_LOGS) {
        systemLogs.pop(); // Remove the oldest if limit is exceeded
    }
    // Stream the log to listening founders
    if (logStreamingSockets.size > 0) {
        logStreamingSockets.forEach(socketId => {
            const targetSocket = io.sockets.sockets.get(socketId);
            if (targetSocket) {
                targetSocket.emit('founder log entry', logEntry);
            }
        });
    }
}

const FOUNDERS = ['Arda Turan Özdemir', 'Sohbett Edelimm'];
function isFounder(username) { return FOUNDERS.includes(username); }

function notifyFounder(text, type) {
    Object.entries(onlineUsers).filter(([, u]) => isFounder(u)).forEach(([id]) => {
        const s = io.sockets.sockets.get(id);
        if (s) s.emit('founder activity', { text, type });
    });
}

// Helper function to generate a unique 6-digit ID for users
function generateUniqueUserId() {
    let id;
    // Get all existing IDs from user profiles
    const existingIds = new Set(Object.values(userProfiles).map(p => p.id).filter(Boolean));
    do {
        id = Math.floor(100000 + Math.random() * 900000).toString();
    } while (existingIds.has(id));
    return id;
}

// Helper function to get roles array safely
function getRoles(username) {
    const profile = userProfiles[username];
    let baseRoles = ['user'];
    if (profile) {
        if (profile.roles && Array.isArray(profile.roles)) baseRoles = profile.roles;
        else if (profile.role) baseRoles = [profile.role]; // Legacy support
    }
    if (isFounder(username)) {
        return [...new Set(['founder', 'admin', ...baseRoles])];
    }
    return [...new Set(baseRoles)];
}

// Helper function to check for admin role
function isAdmin(username) {
    return getRoles(username).includes('admin');
}

function isModerator(username) {
    const roles = getRoles(username);
    return roles.includes('admin') || roles.includes('moderator');
}

// Helper function to check for specific permissions
function hasPermission(username, permission) {
    const roles = getRoles(username);
    if (roles.includes('admin')) return true; // Adminlerin her şeye yetkisi vardır
    
    // Custom Roles Check
    if (serverSettings.customRoles) {
        for (const role of roles) {
            if (serverSettings.customRoles[role] && serverSettings.customRoles[role].permissions && serverSettings.customRoles[role].permissions[permission]) {
                return true;
            }
        }
    }

    if (roles.includes('moderator')) {
        const profile = userProfiles[username];
        // Eğer izinler tanımlanmamışsa (eski moderatörler), varsayılan olarak tam yetki ver
        if (!profile || !profile.permissions) return true;
        return !!profile.permissions[permission];
    }
    return false;
}

// Helper function to get all permissions for a user
function getUserPermissions(username) {
    const permissions = {};
    const possiblePermissions = ['canBan', 'canDeleteGroup', 'canViewLogs', 'canBroadcast', 'canViewMessages', 'canManageRoles', 'canManageUsers', 'canManageServer', 'canManageSiteDesign', 'canViewUsers', 'canViewGroups', 'canViewCustomPage'];
    possiblePermissions.forEach(p => {
        permissions[p] = hasPermission(username, p);
    });
    return permissions;
}

// Dosyalar yoksa oluştur (Hata önlemek için)
if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '{}');
if (!fs.existsSync(MESSAGES_FILE)) fs.writeFileSync(MESSAGES_FILE, '{}');
if (!fs.existsSync(PROFILES_FILE)) fs.writeFileSync(PROFILES_FILE, '{}');
if (!fs.existsSync(GROUPS_FILE)) fs.writeFileSync(GROUPS_FILE, '{}');
if (!fs.existsSync(FRIENDS_FILE)) fs.writeFileSync(FRIENDS_FILE, '{}');
if (!fs.existsSync(GALLERY_FILE)) fs.writeFileSync(GALLERY_FILE, '[]');
if (!fs.existsSync(SETTINGS_FILE)) fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ maintenanceMode: false }));

// Dosyadan verileri yükle
function loadData() {
    if (fs.existsSync(USERS_FILE)) {
        try {
            const data = fs.readFileSync(USERS_FILE);
            users = JSON.parse(data);
        } catch (e) {
            console.error("users.json okunurken hata oluştu:", e);
            users = {};
        }
    }
    if (fs.existsSync(MESSAGES_FILE)) {
        try { 
            const rawData = JSON.parse(fs.readFileSync(MESSAGES_FILE));
            if (Array.isArray(rawData)) {
                // Eski array formatındaysa (eski şifreli mesajlar) temizle ve sıfırla
                messageHistory = {};
                saveMessages();
                console.log("Eski mesajlar temizlendi ve veritabanı yeni formata hazırlandı.");
            } else {
                messageHistory = rawData;
            }
        } catch (e) { console.error("messages.json hatası:", e); }
    }
    if (fs.existsSync(PROFILES_FILE)) {
        try {
            const profileData = fs.readFileSync(PROFILES_FILE, 'utf8');
            // Dosya boşsa veya sadece boşluk içeriyorsa, userProfiles'ı boş bir nesne olarak bırak
            if (profileData.trim() === '') {
                userProfiles = {};
            } else {
                const loadedProfiles = JSON.parse(profileData);
                // Yüklenen verinin geçerli bir nesne olduğundan emin ol (null veya array olmasın)
                if (typeof loadedProfiles === 'object' && loadedProfiles !== null && !Array.isArray(loadedProfiles)) {
                    userProfiles = loadedProfiles;
                }
            }
        } catch (e) {
            console.error("profiles.json okunurken veya parse edilirken hata oluştu. Profil verisi sıfırlandı:", e);
            userProfiles = {}; // Hata durumunda sıfırla
        }
    }
    if (fs.existsSync(GROUPS_FILE)) {
        try { 
            groups = JSON.parse(fs.readFileSync(GROUPS_FILE)); 
            // VERİ TEMİZLEME: Gruplardaki null üyeleri temizle
            let changed = false;
            for (const gid in groups) {
                if (groups[gid] && Array.isArray(groups[gid].members)) {
                    const originalLength = groups[gid].members.length;
                    groups[gid].members = groups[gid].members.filter(m => m !== null && m !== undefined);
                    if (groups[gid].members.length !== originalLength) {
                        changed = true;
                    }
                }
            }
            if (changed) { saveGroups(); console.log("Bozuk grup verisi temizlendi (null üyeler kaldırıldı)."); }
        } catch (e) { console.error("groups.json hatası:", e); }
    }
    if (fs.existsSync(FRIENDS_FILE)) {
        try { friendsData = JSON.parse(fs.readFileSync(FRIENDS_FILE)); } catch (e) { console.error("friends.json hatası:", e); }
    }
     if (fs.existsSync(GALLERY_FILE)) {
        try {
            const galleryData = fs.readFileSync(GALLERY_FILE, 'utf8');
            serverSettings.customPageData.galleryImages = JSON.parse(galleryData);
        } catch (e) { console.error("gallery.json hatası:", e); }
    }
    if (fs.existsSync(EVENTS_FILE)) {
        try { siteEvents = JSON.parse(fs.readFileSync(EVENTS_FILE, 'utf8')); } catch (e) { console.error("events.json hatası:", e); }
    }

    if (fs.existsSync(SETTINGS_FILE)) {
        try { 
            const loadedSettings = JSON.parse(fs.readFileSync(SETTINGS_FILE)); 
            serverSettings = { ...serverSettings, ...loadedSettings };
            if (!serverSettings.allowedCustomPageUsers) serverSettings.allowedCustomPageUsers = [];
            if (!serverSettings.specialDays) {
                serverSettings.specialDays = [
                    { day: 1, month: 1, theme: '#d32f2f', name: 'Mutlu Yıllar!', showFlag: false },
                    { day: 14, month: 2, theme: '#e91e63', name: 'Sevgililer Günü', showFlag: false },
                    { day: 23, month: 4, theme: '#e30a17', name: '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı', showFlag: true },
                    { day: 19, month: 5, theme: '#e30a17', name: '19 Mayıs Atatürk\'ü Anma, Gençlik ve Spor Bayramı', showFlag: true },
                    { day: 15, month: 7, theme: '#e30a17', name: '15 Temmuz Demokrasi ve Milli Birlik Günü', showFlag: true },
                    { day: 30, month: 8, theme: '#e30a17', name: '30 Ağustos Zafer Bayramı', showFlag: true },
                    { day: 29, month: 10, theme: '#e30a17', name: '29 Ekim Cumhuriyet Bayramı', showFlag: true },
                    { day: 10, month: 11, theme: '#212121', name: '10 Kasım Atatürk\'ü Anma Günü', showFlag: true }
                ];
            }
            
            const defaultCustomPageData = {
                todos: [],
                title: 'Özel Sayfa',
                defaultCity: 'Istanbul',
                weatherCities: ['Istanbul', 'Ankara', 'Izmir'],
                themeColor: '#00a884',
                bgColor: '#f8f9fa',
                fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
                showTodo: true,
                showWeather: true,
                showYoutube: true,
                showSpotify: true,
                showCountdown: true,
                showNotes: true,
                showCurrency: true,
                showCalculator: true,
                showPomodoro: true,
                countdowns: [],
                countdownEndMessage: 'Süre Doldu! 🎉',
                countdownTitleColor: '#00a884',
                countdownLabelColor: '#667781',
                countdownBgColor: '#f0f2f5',
                fontColor: '#111b21',
		        galleryImages: [], 
                youtubeVideoId: '',
                spotifyEmbedUrl: '',
                dailyQuote: 'Seni seviyorum.',
                currentMood: '',
                showQuote: true,
                showMood: true,
                darkMode: false,
                instagramPostUrl: '',
                showInstagram: true,
                isHeartRaining: false
            };

            // customPageData'nın bir nesne olduğundan emin ol
            if (!serverSettings.customPageData || typeof serverSettings.customPageData !== 'object') {
                serverSettings.customPageData = { ...defaultCustomPageData };
            }
            
            // Varsayılanlarla mevcut veriyi birleştir
            serverSettings.customPageData = { ...defaultCustomPageData, ...(serverSettings.customPageData || {}) };

            // Dizilerin (Array) korunduğundan emin ol
            if (!Array.isArray(serverSettings.customPageData.todos)) serverSettings.customPageData.todos = [];
            if (!Array.isArray(serverSettings.customPageData.weatherCities)) {
                serverSettings.customPageData.weatherCities = ['Istanbul', 'Ankara', 'Izmir'];
            }
           if (!Array.isArray(serverSettings.customPageData.notes)) serverSettings.customPageData.notes = [];
            if (!Array.isArray(serverSettings.customPageData.galleryImages)) serverSettings.customPageData.galleryImages = [];
            if (!Array.isArray(serverSettings.customPageData.countdowns)) serverSettings.customPageData.countdowns = [];
            // Automations güvenlik kontrolü
            if (!serverSettings.automations) serverSettings.automations = { scheduled: [], modRules: { enabled: false, badWordFilter: false, badWords: [], spamProtection: false, spamLimit: 5, spamWindow: 10, capsFilter: false, capsThreshold: 80, linkFilter: false, maxLength: 0 } };
            if (!Array.isArray(serverSettings.automations.scheduled)) serverSettings.automations.scheduled = [];
            if (!serverSettings.automations.modRules) serverSettings.automations.modRules = { enabled: false };

            // Eksik veriler tamamlandıysa dosyayı güncelle
            saveServerSettings();
            
        } catch (e) { console.error("server-settings.json hatası:", e); }
    }
    // Başlangıçta herkes için varsayılan profil ve ID oluştur
    let profilesChanged = false;
    for (const username in users) {
        if (!userProfiles[username]) {
            userProfiles[username] = { avatar: '', about: 'Hey there! I am using WhatsApp Clone.', blocked: [] };
            profilesChanged = true;
        }
        if (!userProfiles[username].id) {
            userProfiles[username].id = generateUniqueUserId();
            profilesChanged = true;
        }
        if (!userProfiles[username].blocked) {
            userProfiles[username].blocked = [];
            profilesChanged = true;
        }
    }
    // Ana admin kullanıcısının her zaman admin rolüne sahip olmasını sağla
    if (users['admin']) {
        if (!userProfiles['admin']) {
            userProfiles['admin'] = {};
            profilesChanged = true;
        }
        const adminRoles = getRoles('admin');
        if (!adminRoles.includes('admin')) {
            userProfiles['admin'].roles = ['admin'];
            delete userProfiles['admin'].role; // Eski alanı temizle
            profilesChanged = true;
        }
        if (!userProfiles['admin'].adminSettings) {
            userProfiles['admin'].adminSettings = {
                theme: '#00a884',
                defaultPage: 'dashboard',
                widgets: { totalUsers: true, onlineUsers: true, totalGroups: true, totalMessages: true, memoryUsage: true, uptime: true, totalAdmins: true },
                widgetOrder: [ 'totalUsers', 'onlineUsers', 'totalGroups', 'totalMessages', 'memoryUsage', 'uptime', 'totalAdmins' ],
                layout: 'default',
                backgroundPattern: 'none',
                fontSize: 'medium',
                fontFamily: 'segoe',
                fontColor: '#111b21'
            };
            profilesChanged = true;
        }
    }
    if (profilesChanged) { saveProfiles(); console.log("Eksik kullanıcı profilleri ve ID'ler oluşturuldu."); }
    console.log(`Veriler yüklendi: ${Object.keys(users).length} kullanıcı, ${Object.keys(messageHistory).length} sohbet geçmişi.`);
}

// Verileri dosyaya kaydet
function saveData() {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}
function saveMessages() { 
    try {
        fs.writeFileSync(MESSAGES_FILE, JSON.stringify(messageHistory, null, 2)); 
    } catch (e) {
        console.error("Mesajlar kaydedilirken hata:", e);
    }
}
function saveProfiles() { fs.writeFileSync(PROFILES_FILE, JSON.stringify(userProfiles, null, 2)); }
function saveGroups() { fs.writeFileSync(GROUPS_FILE, JSON.stringify(groups, null, 2)); }
function saveFriends() { fs.writeFileSync(FRIENDS_FILE, JSON.stringify(friendsData, null, 2)); }
function saveServerSettings() { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(serverSettings, null, 2), 'utf8'); }
function saveEvents() { try { fs.writeFileSync(EVENTS_FILE, JSON.stringify(siteEvents, null, 2), 'utf8'); } catch(e) { console.error('events.json kayıt hatası:', e); } }

loadData();

// 5. Multer (Dosya Yükleme) Ayarları
const uploadDir = 'uploads/';
if (!fs.existsSync(uploadDir)){
    fs.mkdirSync(uploadDir);
}
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir)
    },
    filename: function (req, file, cb) {
        // Dosya ismini güvenli hale getir (Türkçe karakterler, boşluklar vs. sorun çıkarabilir)
        const safeName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
        cb(null, Date.now() + '-' + safeName)
    }
});
const upload = multer({ storage: storage });

// 6. HTTP Rotaları (GET)
app.get('/', (req, res) => {
    const ua = req.headers['user-agent'];
    if (/mobile/i.test(ua)) {
        const idx = req.url.indexOf('?');
        const search = idx >= 0 ? req.url.substring(idx) : '';
        return res.redirect('/mobile' + search);
    }
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/mobile', (req, res) => {
    res.sendFile(path.join(__dirname, 'mobile.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'login.html'));
});

app.get('/register', (req, res) => {
    res.sendFile(path.join(__dirname, 'register.html'));
});

app.get('/admin', (req, res) => {
    console.log('Admin paneli istendi: ' + req.ip);
    res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get('/moderator', (req, res) => {
    res.sendFile(path.join(__dirname, 'moderator.html'));
});

app.get('/ekip', (req, res) => {
    res.sendFile(path.join(__dirname, 'ekip-panel.html'));
});

app.get('/staff', (req, res) => {
    console.log('Personel paneli istendi: ' + req.ip);
    res.sendFile(path.join(__dirname, 'staff.html'));
});

app.get('/choice', (req, res) => {
    res.sendFile(path.join(__dirname, 'choice.html'));
});

app.get('/user-panel', (req, res) => {
    res.sendFile(path.join(__dirname, 'user-panel.html'));
});

app.get('/arda-panel', (req, res) => {
    const username = req.query.username;
    if (isFounder(username)) {
        res.redirect('/founder-panel?username=' + encodeURIComponent(username));
    } else {
        res.status(403).send('<body style="font-family:sans-serif; text-align:center; padding-top:50px;"><h1>Erişim Reddedildi 🚫</h1><p>Bu sayfa sadece kuruculara özeldir.</p><a href="/login">Giriş Yap</a></body>');
    }
});

app.get('/founder-panel', (req, res) => {
    const username = req.query.username;
    if (isFounder(username)) {
        res.sendFile(path.join(__dirname, 'founder-panel.html'));
    } else {
        res.status(403).send('<body style="background:#000; color:#f00; font-family:monospace; display:flex; justify-content:center; align-items:center; height:100vh;"><h1>ERİŞİM REDDEDİLDİ: YETKİSİZ GİRİŞ TESPİT EDİLDİ</h1></body>');
    }
});

app.get('/custom', (req, res) => {
    const username = req.query.username;
    if (!username) return res.redirect('/login');

    // Erişim Kontrolü: Adminler, moderatörler veya izinli listedekiler girebilir
    if (isAdmin(username) || hasPermission(username, 'canViewCustomPage') || (serverSettings.allowedCustomPageUsers && serverSettings.allowedCustomPageUsers.includes(username))) {
        res.sendFile(path.join(__dirname, 'custom.html'));
    } else {
        // Yetkisiz giriş sayfası
        res.status(403).send(`<body style="font-family: sans-serif; text-align: center; padding-top: 50px; background-color: #f0f2f5;"><h1>Erişim Reddedildi</h1><p>Bu özel sayfayı görüntüleme yetkiniz bulunmamaktadır.</p><a href="/user-panel?username=${encodeURIComponent(username)}" style="color: #00a884; text-decoration: none; font-weight: bold;">Kullanıcı Paneline Dön</a></body>`);
    }
});

app.get('/gallery', (req, res) => {
    res.sendFile(path.join(__dirname, 'gallery.html'));
});

app.get('/roles', (req, res) => {
    res.sendFile(path.join(__dirname, 'roles.html'));
});

app.get('/bots', (req, res) => {
    res.sendFile(path.join(__dirname, 'bots.html'));
});

app.get('/etkinlik', (req, res) => {
    res.sendFile(path.join(__dirname, 'etkinlik.html'));
});

app.get('/change-password', (req, res) => {
    res.sendFile(path.join(__dirname, 'change-password.html'));
});

app.get('/login-2fa', (req, res) => {
    res.sendFile(path.join(__dirname, 'login-2fa.html'));
});

app.get('/api/user-info/:username', (req, res) => {
    const username = req.params.username;
    if (userProfiles[username]) {
        res.json({ 
            avatar: userProfiles[username].avatar,
            about: userProfiles[username].about,
            wallpaper: userProfiles[username].wallpaper,
            customPageContent: userProfiles[username].customPageContent || ''
        });
    } else {
        res.json({ avatar: '' });
    }
});

app.get('/api/choice-data', (req, res) => { // Added maintenanceMode to response
    const { username } = req.query;

    const stats = {
        onlineUsers: Object.keys(onlineUsers).length,
        totalUsers: Object.keys(users).length,
        totalGroups: Object.keys(groups).length,
    };

    // Get last 5 logs
    let recentLogs = [];
    let serverHealth = null;
    let recentUsers = [];

    if (isModerator(username)) {
        recentLogs = systemLogs.slice(0, 5); // Moderatörler de logları görsün

        if (isAdmin(username)) {
            serverHealth = {
                uptime: process.uptime(),
                memoryUsage: (1 - os.freemem() / os.totalmem()) * 100
            };
        }

        recentUsers = Object.entries(userProfiles)
            .filter(([, profile]) => profile.registeredAt)
            .sort(([, a], [, b]) => new Date(b.registeredAt) - new Date(a.registeredAt))
            .slice(0, 5)
            .map(([uname, profile]) => ({
                username: uname,
                avatar: profile.avatar,
                registeredAt: profile.registeredAt
            }));
    }

    res.json({ stats, recentLogs, serverHealth, recentUsers, maintenanceMode: serverSettings.maintenanceMode, isAdmin: isAdmin(username), isModerator: isModerator(username) });
});

// Dashboard detaylı veri endpoint'i
app.get('/api/dashboard-user-data', (req, res) => {
    const { username } = req.query;
    if (!username || !users[username]) return res.json({});
    const profile = userProfiles[username] || {};
    const onlineSet = new Set(Object.values(onlineUsers));

    // Arkadaş listesi
    const myFriends = (friendsData[username]?.friends || []).map(f => ({
        username: f,
        avatar: userProfiles[f]?.avatar || '',
        online: onlineSet.has(f),
        about: userProfiles[f]?.about || '',
        lastSeen: userProfiles[f]?.lastSeen || null
    }));

    // Bekleyen arkadaşlık istekleri
    const pendingRequests = (friendsData[username]?.requests || []).map(f => ({
        username: f,
        avatar: userProfiles[f]?.avatar || ''
    }));

    // Kişisel istatistikler
    let msgCount = 0;
    let recentChats = [];
    const chatMap = {};
    for (const key in messageHistory) {
        const msgs = messageHistory[key];
        if (!Array.isArray(msgs)) continue;
        msgCount += msgs.filter(m => (m.from === username || m.username === username)).length;
        if (!key.startsWith('group-')) {
            const lastMsg = msgs[msgs.length - 1];
            if (lastMsg) {
                const otherUser = lastMsg.from === username ? (msgs.find(m => m.from !== username)?.from) : lastMsg.from;
                if (otherUser && key.includes(username) || key.includes(encodeURIComponent(username))) {
                    if (!chatMap[otherUser]) {
                        chatMap[otherUser] = {
                            username: otherUser,
                            avatar: userProfiles[otherUser]?.avatar || '',
                            lastMsg: lastMsg.text || lastMsg.message || '',
                            time: lastMsg.timestamp || lastMsg.time || null,
                            online: onlineSet.has(otherUser)
                        };
                    }
                }
            }
        }
    }

    // Son sohbetleri bul
    for (const key in messageHistory) {
        if (key.startsWith('group-')) continue;
        const msgs = messageHistory[key];
        if (!Array.isArray(msgs) || msgs.length === 0) continue;
        const hasUser = msgs.some(m => m.from === username || m.username === username);
        if (!hasUser) continue;
        const lastMsg = msgs[msgs.length - 1];
        const otherUser = (lastMsg.from === username || lastMsg.username === username)
            ? msgs.find(m => m.from !== username && m.username !== username)?.from
            : (lastMsg.from || lastMsg.username);
        if (!otherUser || otherUser === username) continue;
        if (!chatMap[otherUser]) {
            chatMap[otherUser] = {
                username: otherUser,
                avatar: userProfiles[otherUser]?.avatar || '',
                lastMsg: lastMsg.image ? '📷 Fotoğraf' : lastMsg.file ? '📎 Dosya' : '🔒 Şifreli mesaj',
                time: lastMsg.timestamp || lastMsg.time || null,
                online: onlineSet.has(otherUser)
            };
        }
    }
    recentChats = Object.values(chatMap).slice(0, 5);

    // Kullanıcının grupları
    const myGroups = Object.entries(groups).filter(([, g]) => g.members?.includes(username)).map(([id, g]) => ({
        id, name: g.name, memberCount: g.members?.length || 0
    }));

    // Uyarılar
    const warnings = profile.warnings || [];

    res.json({
        profile: {
            username,
            avatar: profile.avatar || '',
            about: profile.about || '',
            statusEmoji: profile.statusEmoji || '',
            lastSeen: profile.lastSeen || null,
            registeredAt: profile.registeredAt || null,
            warnings: warnings.length,
            roles: getRoles(username),
            blocked: profile.blocked || [],
            privacy: profile.privacy || {},
            is2faEnabled: profile.is2faEnabled || false,
            email: profile.email || '',
            isEmailVerified: profile.isEmailVerified || false,
            lastIp: profile.lastIp || '',
            id: profile.id || ''
        },
        friends: myFriends,
        pendingRequests,
        stats: {
            messageCount: msgCount,
            friendCount: myFriends.length,
            groupCount: myGroups.length,
            pendingRequests: pendingRequests.length
        },
        recentChats,
        groups: myGroups.slice(0, 5)
    });
});

// Site Tasarım Ayarlarını Getir (Login/Register sayfaları için)
app.get('/api/site-design', (req, res) => {
    res.json(serverSettings.siteDesign || { title: 'WhatsApp Web', headerColor: '#00a884', backgroundColor: '#d1d7db' });
});

// 7. HTTP Rotaları (POST)
app.post('/login', (req, res) => {
    let { username, password } = req.body;
    username = username ? username.trim() : '';
    password = password ? password.trim() : '';

    // Maintenance mode check
    if (serverSettings.maintenanceMode && !isAdmin(username)) {
        return res.send('<script>alert("Sistem şu anda bakımda. Lütfen daha sonra tekrar deneyin."); window.location.href="/login";</script>');
    }

    // Ban check
    if (userProfiles[username] && userProfiles[username].isBanned) {
        return res.send('<script>alert("Hesabınız yasaklanmıştır. Yönetici ile iletişime geçin."); window.location.href="/login";</script>');
    }

    if (users[username] && users[username] === password) {
        // 2FA Check
        if (userProfiles[username]?.is2faEnabled) {
            // Redirect to 2FA page instead of main app
            return res.redirect(`/login-2fa?username=${encodeURIComponent(username)}`);
        }

        // Şifre değiştirme zorunluluğu kontrolü
        if (userProfiles[username] && userProfiles[username].forcePasswordChange) {
            return res.redirect(`/change-password?username=${encodeURIComponent(username)}`);
        }

        // IP Adresini Kaydet
        if (!userProfiles[username]) userProfiles[username] = {};
        const loginIp = req.ip || req.connection.remoteAddress;
        const loginUa = req.headers['user-agent'] || 'Bilinmeyen Cihaz';
        userProfiles[username].lastIp = loginIp;
        userProfiles[username].lastUserAgent = loginUa;
        // Giriş geçmişi
        if (!userProfiles[username].loginHistory) userProfiles[username].loginHistory = [];
        userProfiles[username].loginHistory.unshift({ ip: loginIp, ua: loginUa, date: new Date().toISOString(), status: 'success' });
        if (userProfiles[username].loginHistory.length > 20) userProfiles[username].loginHistory = userProfiles[username].loginHistory.slice(0, 20);
        saveProfiles();

        res.redirect(`/choice?username=${encodeURIComponent(username)}`);
    } else {
        res.send('<script>alert("Kullanıcı adı veya şifre hatalı!"); window.location.href="/login";</script>');
    }
});

app.post('/login-2fa', (req, res) => {
    let { username, token } = req.body;
    username = username ? username.trim() : '';
    token = token ? token.trim() : '';

    const profile = userProfiles[username];

    if (!profile || !profile.is2faEnabled || !profile.twoFactorSecret) {
        return res.send('<script>alert("İki adımlı doğrulama bu hesap için etkin değil."); window.location.href="/login";</script>');
    }

    const verified = speakeasy.totp.verify({
        secret: profile.twoFactorSecret,
        encoding: 'base32',
        token: token,
        window: 1
    });

    if (verified) {
        // IP Adresini Kaydet
        profile.lastIp = req.ip || req.connection.remoteAddress;
        profile.lastUserAgent = req.headers['user-agent'] || 'Bilinmeyen Cihaz';
        saveProfiles();
        res.redirect(`/choice?username=${encodeURIComponent(username)}`);
    } else {
        res.send(`<script>alert("Doğrulama kodu yanlış!"); window.location.href="/login-2fa?username=${encodeURIComponent(username)}";</script>`);
    }
});

app.post('/change-password', (req, res) => {
    let { username, newPassword } = req.body;
    username = username ? username.trim() : '';
    newPassword = newPassword ? newPassword.trim() : '';

    if (!username || !newPassword) {
        return res.send('<script>alert("Yeni şifre boş olamaz!"); window.history.back();</script>');
    }

    if (users[username]) {
        users[username] = newPassword;
        if (userProfiles[username]) userProfiles[username].forcePasswordChange = false;
        saveData();
        saveProfiles();
        res.send('<script>alert("Şifreniz başarıyla değiştirildi. Lütfen yeni şifrenizle giriş yapın."); window.location.href="/login";</script>');
    } else {
        res.redirect('/login');
    }
});

app.post('/register', (req, res) => {
    let { username, password, email } = req.body;
    username = username ? username.trim() : '';
    password = password ? password.trim() : '';
    email = email ? email.trim() : '';

    if (!serverSettings.allowRegistration) {
        return res.send('<script>alert("Yeni üye kaydı şu anda kapalıdır."); window.location.href="/login";</script>');
    }

    if (!username || !password || !email) {
        return res.send('<script>alert("Kullanıcı adı, e-posta ve şifre boş olamaz!"); window.location.href="/register";</script>');
    }

    if (users[username]) {
        return res.send('<script>alert("Bu kullanıcı adı zaten alınmış."); window.location.href="/register";</script>');
    }

    users[username] = password;
    // Yeni kullanıcıya ID ata
    userProfiles[username] = {
        id: generateUniqueUserId(),
        avatar: '',
        about: 'Hey there! I am using WhatsApp Clone.',
        email: email,
        blocked: [],
        registeredAt: new Date().toISOString()
    };
    saveData();
    addLog('INFO', `Yeni kullanıcı kaydoldu: ${username}`);
    notifyFounder(`Yeni kayıt: ${username}`, 'join');
    saveProfiles();

    // Hoşgeldin E-postası Gönder
    if (transporter) {
        const mailOptions = {
            from: '"Sohbet Uygulaması" <noreply@sohbetapp.com>',
            to: email,
            subject: 'Aramıza Hoşgeldin! 🎉',
            html: `<h3>Merhaba ${username},</h3><p>Sohbet uygulamamıza kayıt olduğun için teşekkür ederiz.</p><p>Hesabın başarıyla oluşturuldu. Hemen giriş yap ve sohbete başla!</p>`
        };
        transporter.sendMail(mailOptions, (error, info) => {
            if (error) console.log('Mail gönderme hatası:', error);
            else console.log('Hoşgeldin maili gönderildi:', info.response);
        });
    }

    res.redirect('/login');
});

// Dosya yükleme rotaları
app.post('/upload', upload.single('file'), (req, res) => {
    if (req.file) {
        if (req.file.size > serverSettings.maxFileSizeMB * 1024 * 1024) {
            fs.unlink(req.file.path, () => {});
            return res.status(400).json({ error: `Dosya boyutu çok büyük. Maksimum: ${serverSettings.maxFileSizeMB}MB` });
        }
        res.json({ 
            url: `/${uploadDir}${req.file.filename}`,
            originalName: req.file.originalname,
            mimetype: req.file.mimetype,
            size: req.file.size
        });
    } else {
        res.status(400).send('Dosya yüklenemedi.');
    }
});

app.post('/upload-avatar', upload.single('avatar'), (req, res) => {
    const { username } = req.body;
    if (req.file && username && users[username]) {
        if (req.file.size > serverSettings.maxFileSizeMB * 1024 * 1024) {
            fs.unlink(req.file.path, () => {});
            return res.status(400).send('Dosya boyutu çok büyük.');
        }
        const avatarUrl = `/${uploadDir}${req.file.filename}`;
        if (!userProfiles[username]) userProfiles[username] = {};
        userProfiles[username].avatar = avatarUrl;
        io.emit('profile update', { username, avatar: avatarUrl });
        saveProfiles();
        res.sendStatus(200);
    } else {
        res.status(400).send('Avatar yüklenemedi.');
    }
});

app.post('/upload-panel-bg', upload.single('bg'), (req, res) => {
    const { username } = req.body;
    if (req.file && username && users[username]) {
        if (req.file.size > 10 * 1024 * 1024) {
            fs.unlink(req.file.path, () => {});
            return res.status(400).json({ error: 'Dosya 10MB\'dan büyük olamaz.' });
        }
        const bgUrl = `/${uploadDir}${req.file.filename}`;
        if (!userProfiles[username]) userProfiles[username] = {};
        if (!userProfiles[username].panelSettings) userProfiles[username].panelSettings = {};
        userProfiles[username].panelSettings.backgroundPhoto = bgUrl;
        saveProfiles();
        res.json({ url: bgUrl });
    } else {
        res.status(400).json({ error: 'Yüklenemedi.' });
    }
});

app.post('/upload-group-avatar', upload.single('avatar'), (req, res) => {
    const { groupId } = req.body;
    if (req.file && groupId && groups[groupId]) {
        if (req.file.size > serverSettings.maxFileSizeMB * 1024 * 1024) {
            fs.unlink(req.file.path, () => {});
            return res.status(400).send('Dosya boyutu çok büyük.');
        }
        const avatarUrl = `/${uploadDir}${req.file.filename}`;
        groups[groupId].avatar = avatarUrl;
        io.to(groupId).emit('group update', { groupId, avatar: avatarUrl });
        saveGroups();
        res.sendStatus(200);
    } else {
        res.status(400).send('Grup avatarı yüklenemedi.');
    }
});

app.post('/upload-admin-wallpaper', upload.single('wallpaper'), (req, res) => {
    const { username } = req.body;
    if (req.file && username && isAdmin(username)) {
        if (req.file.size > serverSettings.maxFileSizeMB * 1024 * 1024) {
            fs.unlink(req.file.path, () => {});
            return res.status(400).send('Dosya boyutu çok büyük.');
        }
        const wallpaperUrl = `/${uploadDir}${req.file.filename}`;
        if (!userProfiles[username]) userProfiles[username] = {};
        if (!userProfiles[username].adminSettings) {
             userProfiles[username].adminSettings = {};
        }
        
        userProfiles[username].adminSettings.adminWallpaper = wallpaperUrl;
        saveProfiles();

        const socketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === username);
        if (socketId) {
             io.to(socketId).emit('role update', { roles: getRoles(username), settings: userProfiles[username].adminSettings, permissions: getUserPermissions(username) });
        }
        
        res.json({ url: wallpaperUrl });
    } else {
        res.status(400).send('Duvar kağıdı yüklenemedi.');
    }
});

// 8. Socket.IO Bağlantı Mantığı
let onlineUsers = {}; // { socketId: username }
let activeSessions = {}; // { socketId: { username, ip, userAgent, connectedAt } }

io.on('connection', (socket) => {
    let currentUsername = '';

    socket.on('join', (username) => {
        console.log(`[DEBUG join] username="${username}"`);
        // Maintenance mode check
        if (serverSettings.maintenanceMode && !isAdmin(username)) {
            socket.emit('maintenance kick');
            socket.disconnect(true);
            return;
        }

        // Ban check
        if (userProfiles[username] && userProfiles[username].isBanned) {
            socket.emit('ban kick');
            socket.disconnect(true);
            return;
        }

        // IP Adresini Kaydet (Socket üzerinden)
        if (userProfiles[username]) {
            // X-Forwarded-For header'ı varsa onu kullan, yoksa handshake address
            userProfiles[username].lastIp = socket.handshake.headers['x-forwarded-for'] || socket.handshake.address;
            userProfiles[username].lastUserAgent = socket.handshake.headers['user-agent'] || 'Bilinmeyen Cihaz';
            saveProfiles();
        }

        currentUsername = username;
        onlineUsers[socket.id] = username;
        console.log(`${username} bağlandı.`);
        addLog('INFO', `${username} bağlandı.`);
        notifyFounder(`${username} bağlandı`, 'join');

        // Oturum Bilgilerini Kaydet
        const ip = socket.handshake.headers['x-forwarded-for'] || socket.handshake.address;
        const userAgent = socket.handshake.headers['user-agent'] || 'Bilinmeyen Cihaz';
        activeSessions[socket.id] = {
            username,
            ip,
            userAgent,
            connectedAt: new Date().toISOString()
        };

        socket.broadcast.emit('new user', username);
        socket.broadcast.emit('user status', { username, status: 'online' });

        // Ekip paneli online listesini güncelle
        if (isModerator(username) || isFounder(username)) {
            setTimeout(() => {
                const members = Object.values(activeSessions)
                    .filter(s => s.username && (isModerator(s.username) || isFounder(s.username)))
                    .map(s => ({
                        username: s.username,
                        role: isFounder(s.username) ? 'founder' : (isAdmin(s.username) ? 'admin' : 'moderator'),
                        avatar: userProfiles[s.username]?.avatar || ''
                    }));
                broadcastToStaff('staff online members', members);
                broadcastToStaff('staff online count', { count: members.length });
            }, 200);
        }
        
        socket.emit('special days list', serverSettings.specialDays);
        // Arkadaş verilerini gönder
        if (!friendsData[username]) friendsData[username] = { friends: [], requests: [], sent: [] };

        // --- VERİ YÜKLEME OPTİMİZASYONU ---
        // Sayfanın yavaş yüklenmesini önlemek için sadece gerekli verileri gönderiyoruz.

        // 1. Adım: Son mesajları hesapla
        const lastMessages = {};
        Object.keys(messageHistory).forEach(key => {
            const msgs = messageHistory[key];
            if (!msgs || msgs.length === 0) return;
            
            let lastMsg = null;
            for (let i = msgs.length - 1; i >= 0; i--) {
                if (!msgs[i].deletedFor || !msgs[i].deletedFor.includes(username)) {
                    lastMsg = msgs[i];
                    break;
                }
            }
            if (!lastMsg) return;

            if (groups[key]) {
                if (groups[key].members.includes(username)) {
                    lastMessages[key] = { ...lastMsg, isGroup: true };
                }
            } else {
                if (lastMsg.from === username || lastMsg.to === username) {
                    const otherUser = lastMsg.from === username ? lastMsg.to : lastMsg.from;
                    lastMessages[otherUser] = { ...lastMsg, isGroup: false };
                }
            }
        });

        // 2. Adım: Gerekli kullanıcı profillerini topla (arkadaşlar, sohbet geçmişi olanlar vb.)
        const relevantUsers = new Set([username]);
        if (friendsData[username]) { // friendsData[username] null olabilir
            [...friendsData[username].friends, ...friendsData[username].requests, ...friendsData[username].sent].forEach(u => relevantUsers.add(u));
        }
        Object.keys(lastMessages).forEach(id => {
            if (lastMessages[id].isGroup && groups[id] && groups[id].members) {
                groups[id].members.forEach(m => relevantUsers.add(m));
            } else {
                relevantUsers.add(id);
            }
        });

        const essentialProfiles = {};
        relevantUsers.forEach(u => {
            if (userProfiles[u]) essentialProfiles[u] = userProfiles[u];
        });

        // 3. Adım: Tüm verileri istemciye gönder
        socket.emit('user list', Object.keys(users));
        socket.emit('my friends', friendsData[username]);
        // Kullanıcının rolünü bilmesi için özel olay
        const adminSettings = userProfiles[username]?.adminSettings || {};
        const roles = getRoles(username);

        socket.emit('role update', {
            roles: roles,
            settings: adminSettings,
            permissions: getUserPermissions(username),
            staffSettings: userProfiles[username]?.staffSettings || {}
        });

        // Kullanıcının sadece üye olduğu grupları gönder
        const userGroups = {};
        for (const groupId in groups) {
            if (groups[groupId].members && groups[groupId].members.includes(username)) {
                userGroups[groupId] = groups[groupId];
            }
        }
        socket.emit('group list', userGroups);
        socket.emit('profile list', { profiles: essentialProfiles, customRoles: serverSettings.customRoles }); // Sadece gerekli profilleri ve rolleri gönder
        socket.emit('online users', Object.values(onlineUsers));
        socket.emit('last messages', lastMessages);
    });

    socket.on('find user by id', (userId) => {
        if (!userId) return;
        const foundUsername = Object.keys(userProfiles).find(username => userProfiles[username].id === userId.trim());
        
        if (foundUsername && foundUsername !== currentUsername) {
            socket.emit('user found', {
                username: foundUsername,
                avatar: userProfiles[foundUsername].avatar || ''
            });
        } else {
            socket.emit('user not found', userId);
        }
    });

    // --- Kullanıcı Arama ---
    socket.on('search users', ({ query, requester }) => {
        if (!query || query.length < 1) return;
        const onlineSet = new Set(Object.values(onlineUsers));
        const results = Object.keys(users)
            .filter(u => u !== requester && u.toLowerCase().includes(query.toLowerCase()))
            .slice(0, 10)
            .map(u => ({
                username: u,
                avatar: userProfiles[u]?.avatar || '',
                online: onlineSet.has(u)
            }));
        socket.emit('search results', results);
    });

    // --- Arkadaşlık İşlemleri ---
    socket.on('send friend request', (target) => {
        if (users[target] && target !== currentUsername) {
            if (!friendsData[currentUsername]) friendsData[currentUsername] = { friends: [], requests: [], sent: [] };
            if (!friendsData[target]) friendsData[target] = { friends: [], requests: [], sent: [] };

            // Zaten arkadaş mı veya istek var mı kontrol et
            if (!friendsData[currentUsername].friends.includes(target) &&
                !friendsData[currentUsername].sent.includes(target) &&
                !friendsData[currentUsername].requests.includes(target)) {
                
                friendsData[currentUsername].sent.push(target);
                friendsData[target].requests.push(currentUsername);
                saveFriends();
                
                socket.emit('my friends', friendsData[currentUsername]);
                const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === target);
                if (targetSocketId) io.to(targetSocketId).emit('my friends', friendsData[target]);
            }
        }
    });

    socket.on('accept friend request', (target) => {
        if (friendsData[currentUsername] && friendsData[currentUsername].requests.includes(target)) {
            // İsteklerden kaldır
            friendsData[currentUsername].requests = friendsData[currentUsername].requests.filter(u => u !== target);
            friendsData[target].sent = friendsData[target].sent.filter(u => u !== currentUsername);
            
            // Arkadaşlara ekle
            friendsData[currentUsername].friends.push(target);
            friendsData[target].friends.push(currentUsername);
            saveFriends();

            socket.emit('my friends', friendsData[currentUsername]);
            const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === target);
            if (targetSocketId) io.to(targetSocketId).emit('my friends', friendsData[target]);
        }
    });

    socket.on('reject friend request', (target) => {
        if (friendsData[currentUsername]) {
            friendsData[currentUsername].requests = friendsData[currentUsername].requests.filter(u => u !== target);
            if (friendsData[target]) {
                friendsData[target].sent = friendsData[target].sent.filter(u => u !== currentUsername);
            }
            saveFriends();

            socket.emit('my friends', friendsData[currentUsername]);
            const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === target);
            if (targetSocketId) io.to(targetSocketId).emit('my friends', friendsData[target]);
        }
    });

    socket.on('remove friend', (target) => {
        if (friendsData[currentUsername] && friendsData[currentUsername].friends.includes(target)) {
            friendsData[currentUsername].friends = friendsData[currentUsername].friends.filter(u => u !== target);
            if (friendsData[target]) {
                friendsData[target].friends = friendsData[target].friends.filter(u => u !== currentUsername);
            }
            saveFriends();

            socket.emit('my friends', friendsData[currentUsername]);
            const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === target);
            if (targetSocketId) io.to(targetSocketId).emit('my friends', friendsData[target]);
            
            // Sohbet geçmişini de temizlemek isterseniz buraya ekleyebilirsiniz, 
            // ancak genellikle arkadaşlıktan çıkarınca mesajlar kalır.
        }
    });

    // --- Engelleme İşlemleri ---
    socket.on('block user', (targetUsername) => {
        if (!currentUsername || !targetUsername || currentUsername === targetUsername) return;
        if (!userProfiles[currentUsername]) userProfiles[currentUsername] = { blocked: [] };
        if (!userProfiles[currentUsername].blocked) userProfiles[currentUsername].blocked = [];

        if (!userProfiles[currentUsername].blocked.includes(targetUsername)) {
            userProfiles[currentUsername].blocked.push(targetUsername);
            saveProfiles();
            // Kullanıcıya engellemenin başarılı olduğunu ve güncel engellenenler listesini gönder
            socket.emit('profile update', { 
                username: currentUsername, 
                blocked: userProfiles[currentUsername].blocked 
            });
        }
    });

    socket.on('unblock user', (targetUsername) => {
        if (!currentUsername || !targetUsername) return;
        if (userProfiles[currentUsername] && userProfiles[currentUsername].blocked) {
            const index = userProfiles[currentUsername].blocked.indexOf(targetUsername);
            if (index > -1) {
                userProfiles[currentUsername].blocked.splice(index, 1);
                saveProfiles();
                // Kullanıcıya engellemenin kaldırıldığını ve güncel listeyi gönder
                socket.emit('profile update', { 
                    username: currentUsername, 
                    blocked: userProfiles[currentUsername].blocked 
                });
            }
        }
    });

    socket.on('private message', (data) => {
        // Oto-moderasyon
        const modResult = autoMod(data.text || '', currentUsername);
        if (modResult) {
            socket.emit('message blocked', modResult);
            addBotLog(`[OTO-MOD] ${currentUsername} → ${modResult.reason}: "${String(data.text || '').substring(0,40)}"`);
            return;
        }
        // Engelleme kontrolü
        if (userProfiles[data.to]?.blocked?.includes(currentUsername)) return;
        if (userProfiles[currentUsername]?.blocked?.includes(data.to)) return;

        const recipientSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === data.to);
        const chatKey = [currentUsername, data.to].sort().join('-');
        if (!messageHistory[chatKey]) messageHistory[chatKey] = [];
        messageHistory[chatKey].push(data);
        saveMessages();

        if (recipientSocketId) {
            io.to(recipientSocketId).emit('private message', data);
        }
    });
    
    socket.on('group message', (data) => {
        const modResultG = autoMod(data.text || '', currentUsername);
        if (modResultG) {
            socket.emit('message blocked', modResultG);
            addBotLog(`[OTO-MOD] ${currentUsername} → ${modResultG.reason}`);
            return;
        }
        if (groups[data.groupId] && groups[data.groupId].members && groups[data.groupId].members.includes(currentUsername)) {
            if (!messageHistory[data.groupId]) messageHistory[data.groupId] = [];
            messageHistory[data.groupId].push(data);
            saveMessages();
            socket.to(data.groupId).emit('group message', data);
        }
    });

    socket.on('get history', ({ withUser, isGroup }) => {
        let history = [];
        if (isGroup) {
            history = messageHistory[withUser] || [];
        } else {
            const chatKey = [currentUsername, withUser].sort().join('-');
            history = messageHistory[chatKey] || [];
        }
        // Filtrele: Benden silinenleri gönderme
        history = history.filter(m => !m.deletedFor || !m.deletedFor.includes(currentUsername));
        socket.emit('history', history);
    });

    socket.on('mark messages read', ({ sender }) => {
        const readerSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === sender);
        if (readerSocketId) {
            io.to(readerSocketId).emit('messages read', { by: currentUsername });
        }
    });
    
    socket.on('delete message', (messageId) => {
        for (const key in messageHistory) {
            const index = messageHistory[key].findIndex(m => m.id === messageId);
            if (index > -1 && messageHistory[key][index].from === currentUsername) {
                messageHistory[key][index].text = '🚫 Bu mesaj silindi';
                messageHistory[key][index].deleted = true;
                saveMessages();
                io.emit('message deleted', { messageId });
                break;
            }
        }
    });

    socket.on('delete message for me', (messageId) => {
        for (const key in messageHistory) {
            const msg = messageHistory[key].find(m => m.id === messageId);
            if (msg) {
                if (!msg.deletedFor) msg.deletedFor = [];
                if (!msg.deletedFor.includes(currentUsername)) {
                    msg.deletedFor.push(currentUsername);
                    saveMessages();
                    socket.emit('message deleted for me', { messageId });
                }
                break;
            }
        }
    });

    socket.on('typing', ({ to, isGroup }) => {
        const data = { from: currentUsername, isGroup, groupId: isGroup ? to : null };
        if (isGroup) {
            socket.to(to).emit('typing', data);
        } else {
            // Engelleme kontrolü
            if (userProfiles[to]?.blocked?.includes(currentUsername)) return;
            if (userProfiles[currentUsername]?.blocked?.includes(to)) return;

            const recipientSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === to);
            if (recipientSocketId) io.to(recipientSocketId).emit('typing', data);
        }
    });

    socket.on('stop typing', ({ to, isGroup }) => {
        const data = { from: currentUsername, isGroup, groupId: isGroup ? to : null };
        if (isGroup) {
            socket.to(to).emit('stop typing', data);
        } else {
            // Engelleme kontrolü
            if (userProfiles[to]?.blocked?.includes(currentUsername)) return;
            if (userProfiles[currentUsername]?.blocked?.includes(to)) return;

            const recipientSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === to);
            if (recipientSocketId) io.to(recipientSocketId).emit('stop typing', data);
        }
    });

    socket.on('clear chat', ({ recipientId, isGroup }) => {
        if (isGroup) {
            if (groups[recipientId] && groups[recipientId].members.includes(currentUsername)) {
                messageHistory[recipientId] = [];
                saveMessages();
                io.to(recipientId).emit('chat cleared', recipientId);
            }
        } else {
            const chatKey = [currentUsername, recipientId].sort().join('-');
            if (messageHistory[chatKey]) {
                messageHistory[chatKey] = [];
                saveMessages();
                // Her iki tarafa da bildir
                socket.emit('chat cleared', recipientId);
                const recipientSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === recipientId);
                if (recipientSocketId) {
                    io.to(recipientSocketId).emit('chat cleared', currentUsername);
                }
            }
        }
    });
    
    socket.on('create group', ({ name, members, description, type, avatarBase64 }) => {
        const groupId = 'group-' + Date.now();
        members.push(currentUsername);

        let avatarUrl = '';
        const createGroupAndEmit = (finalAvatarUrl) => {
            groups[groupId] = { id: groupId, name, members: [...new Set(members)], createdBy: currentUsername, avatar: finalAvatarUrl, description: description || '', type: type || 'public' };
            
            members.forEach(member => {
                const memberSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === member);
                if (memberSocketId) io.sockets.sockets.get(memberSocketId)?.join(groupId);
            });

            saveGroups();
            // io.emit('new group', groups[groupId]); // Herkese gönderme
            io.to(groupId).emit('new group', groups[groupId]); // Sadece üyelere gönder
        };

        if (avatarBase64) {
            const filename = `img-${Date.now()}`;
            base64Img.img(avatarBase64, uploadDir, filename, (err, filepath) => {
                if (err || !filepath) {
                    console.error("Grup avatarı kaydedilirken hata:", err);
                    // Hata olsa bile grup avatrsız oluşturulsun
                    createGroupAndEmit('');
                    return;
                }
                avatarUrl = `/${filepath.replace(/\\/g, '/')}`; // Windows'taki ters slash'ları düzelt
                createGroupAndEmit(avatarUrl);
            });
        } else {
            createGroupAndEmit(avatarUrl);
        }
        
    });

    socket.on('update group name', ({ groupId, name }) => {
        if (groups[groupId] && groups[groupId].members.includes(currentUsername)) {
            groups[groupId].name = name;
            saveGroups();
            io.to(groupId).emit('group update', { groupId, name });
        }
    });

    socket.on('add group members', ({ groupId, newMembers }) => {
        if (groups[groupId] && groups[groupId].members.includes(currentUsername)) {
            const uniqueMembers = newMembers.filter(m => !groups[groupId].members.includes(m));
            groups[groupId].members.push(...uniqueMembers);
            saveGroups();
            
            uniqueMembers.forEach(member => {
                const socketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === member);
                if (socketId) io.sockets.sockets.get(socketId)?.join(groupId);
            });
            io.to(groupId).emit('group update', { groupId, members: groups[groupId].members });
        }
    });
    
    socket.on('delete group', (groupId) => {
        if (groups[groupId] && groups[groupId].createdBy === currentUsername) {
            delete groups[groupId];
            if (messageHistory[groupId]) delete messageHistory[groupId];
            saveGroups();
            saveMessages();
            io.emit('group deleted', groupId);
        }
    });

    socket.on('remove group member', ({ groupId, memberUsername }) => {
        if (groups[groupId] && groups[groupId].createdBy === currentUsername) {
            // Üyeyi listeden çıkar
            groups[groupId].members = groups[groupId].members.filter(m => m !== memberUsername);
            saveGroups();

            // Gruba güncelleme gönder (Kalanlar listeyi güncel görsün)
            io.to(groupId).emit('group update', { groupId, members: groups[groupId].members });

            // Çıkarılan kişiye bildir ve odadan at
            const removedSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === memberUsername);
            if (removedSocketId) {
                const removedSocket = io.sockets.sockets.get(removedSocketId);
                if (removedSocket) {
                    removedSocket.leave(groupId);
                    removedSocket.emit('removed from group', groupId);
                }
            }
        }
    });

    socket.on('add reaction', ({ messageId, reaction }) => {
        for (const key in messageHistory) {
            const msg = messageHistory[key].find(m => m.id === messageId);
            if (msg) {
                if (!msg.reactions) msg.reactions = {};
                msg.reactions[currentUsername] === reaction ? delete msg.reactions[currentUsername] : msg.reactions[currentUsername] = reaction;
                saveMessages();
                io.emit('reaction update', { messageId, reactions: msg.reactions });
                break;
            }
        }
    });
    
    socket.on('vote poll', ({ messageId, optionId }) => {
        if (!currentUsername) return;
        for (const key in messageHistory) {
            // Hata önleme: Mesaj geçmişi dizisi kontrolü
            if (!Array.isArray(messageHistory[key])) continue;

            const msg = messageHistory[key].find(m => m.id === messageId);
            if (msg && msg.text.startsWith('POLL:')) {
                try {
                    const pollData = JSON.parse(msg.text.substring(5));
                    // Veri bütünlüğü kontrolü
                    if (!pollData || !pollData.options) continue;

                    const option = pollData.options.find(o => o.id === optionId);
                    if (option) {
                        if (!option.votes) option.votes = []; // Votes dizisi yoksa oluştur
                        const voteIndex = option.votes.indexOf(currentUsername);
                        voteIndex > -1 ? option.votes.splice(voteIndex, 1) : option.votes.push(currentUsername);
                        msg.text = 'POLL:' + JSON.stringify(pollData);
                        saveMessages();
                        io.emit('poll updated', { messageId, pollData });
                    }
                } catch (e) {
                    console.error("Anket oylama hatası:", e);
                }
                break;
            }
        }
    });

    socket.on('update profile', (data) => {
        if (!currentUsername) return;

        const updatePayload = { username: currentUsername };
        let updated = false;

        if (data.about !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].about = data.about;
            updatePayload.about = data.about;
            updated = true;
        }

        if (data.email !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].email = data.email;
            userProfiles[currentUsername].isEmailVerified = false; // E-posta değişince doğrulamayı sıfırla
            updatePayload.email = data.email;
            updated = true;
        }

        if (data.privacy !== undefined) {
            if (!userProfiles[currentUsername].privacy) userProfiles[currentUsername].privacy = {};
            Object.assign(userProfiles[currentUsername].privacy, data.privacy);
            updatePayload.privacy = userProfiles[currentUsername].privacy;
            updated = true;
        }

        if (data.wallpaper !== undefined) {
            userProfiles[currentUsername].wallpaper = data.wallpaper;
            updatePayload.wallpaper = data.wallpaper;
            updated = true;
        }

        if (data.blocked !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].blocked = data.blocked;
            updatePayload.blocked = data.blocked;
            updated = true;
        }

        if (data.adminSettings !== undefined) {
            if (!userProfiles[currentUsername].adminSettings) userProfiles[currentUsername].adminSettings = {};
            Object.assign(userProfiles[currentUsername].adminSettings, data.adminSettings);
            updatePayload.adminSettings = userProfiles[currentUsername].adminSettings;
            updated = true;
        }

        if (data.preferences !== undefined) {
            if (!userProfiles[currentUsername].preferences) userProfiles[currentUsername].preferences = {};
            Object.assign(userProfiles[currentUsername].preferences, data.preferences);
            updatePayload.preferences = userProfiles[currentUsername].preferences;
            updated = true;
        }

        if (data.panelSettings !== undefined) {
            if (!userProfiles[currentUsername].panelSettings) userProfiles[currentUsername].panelSettings = {};
            Object.assign(userProfiles[currentUsername].panelSettings, data.panelSettings);
            updatePayload.panelSettings = userProfiles[currentUsername].panelSettings;
            updated = true;
        }

        if (data.customPageContent !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].customPageContent = data.customPageContent;
            updatePayload.customPageContent = data.customPageContent;
            updated = true;
        }

        if (data.staffSettings !== undefined) {
            if (!userProfiles[currentUsername].staffSettings) userProfiles[currentUsername].staffSettings = {};
            Object.assign(userProfiles[currentUsername].staffSettings, data.staffSettings);
            updatePayload.staffSettings = userProfiles[currentUsername].staffSettings;
            updated = true;
        }

        if (data.privateNotes !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].privateNotes = data.privateNotes;
            updatePayload.privateNotes = data.privateNotes;
            updated = true;
        }

        if (data.privateFiles !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].privateFiles = data.privateFiles;
            updatePayload.privateFiles = data.privateFiles;
            updated = true;
        }

        if (data.privateTodos !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].privateTodos = data.privateTodos;
            updatePayload.privateTodos = data.privateTodos;
            updated = true;
        }

        if (data.privateVault !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].privateVault = data.privateVault;
            updatePayload.privateVault = data.privateVault;
            updated = true;
        }

        if (data.privateLinks !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].privateLinks = data.privateLinks;
            updatePayload.privateLinks = data.privateLinks;
            updated = true;
        }

        if (data.privateDiary !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].privateDiary = data.privateDiary;
            updatePayload.privateDiary = data.privateDiary;
            updated = true;
        }

        if (data.privateSnippets !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].privateSnippets = data.privateSnippets;
            updatePayload.privateSnippets = data.privateSnippets;
            updated = true;
        }

        if (data.cardSettings !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].cardSettings = data.cardSettings;
            updated = true;
        }

        if (data.notifications !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].notifications = data.notifications;
            updated = true;
        }

        if (data.chatSettings !== undefined) {
            if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
            userProfiles[currentUsername].chatSettings = data.chatSettings;
            updated = true;
        }

        if (updated) {
            saveProfiles();
            socket.broadcast.emit('profile update', updatePayload);
        }
    });

    // --- E-posta Doğrulama ---
    socket.on('user send verification email', () => {
        if (!currentUsername) return;
        const profile = userProfiles[currentUsername];
        
        if (!profile || !profile.email) {
            return socket.emit('admin error', 'Kayıtlı bir e-posta adresi bulunamadı.');
        }

        if (!transporter) {
            return socket.emit('admin error', 'E-posta servisi şu anda aktif değil.');
        }

        const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
        profile.emailVerificationCode = verificationCode;
        saveProfiles();

        const mailOptions = {
            from: '"Sohbet Uygulaması" <noreply@sohbetapp.com>',
            to: profile.email,
            subject: 'E-posta Doğrulama Kodu',
            html: `<h3>Merhaba ${currentUsername},</h3><p>E-posta doğrulama kodunuz:</p><h2 style="color: #00a884;">${verificationCode}</h2><p>Bu kodu kimseyle paylaşmayın.</p>`
        };

        transporter.sendMail(mailOptions, (error, info) => {
            if (error) {
                console.error('Mail gönderme hatası:', error);
                socket.emit('admin error', 'E-posta gönderilemedi. Lütfen adresi kontrol edin.');
            } else {
                socket.emit('verification email sent', 'Doğrulama kodu e-posta adresinize gönderildi.');
            }
        });
    });

    socket.on('user verify email code', (code) => {
        if (!currentUsername) return;
        const profile = userProfiles[currentUsername];

        if (profile && profile.emailVerificationCode && profile.emailVerificationCode === code.trim()) {
            profile.isEmailVerified = true;
            delete profile.emailVerificationCode;
            saveProfiles();
            socket.emit('email verified', 'E-posta adresiniz başarıyla doğrulandı!');
            io.emit('profile update', { username: currentUsername, isEmailVerified: true });
        } else {
            socket.emit('admin error', 'Hatalı doğrulama kodu.');
        }
    });

    // --- Kullanıcı Paneli Verileri ---
    socket.on('user get stats', () => {
        if (!currentUsername) return;
        
        let messageCount = 0;
        if (messageHistory) {
             Object.values(messageHistory).flat().forEach(msg => {
                 if (msg.from === currentUsername) messageCount++;
             });
        }

        let groupCount = 0;
        Object.values(groups).forEach(g => {
            if (g.members && g.members.includes(currentUsername)) groupCount++;
        });

        const friendCount = (friendsData[currentUsername] && friendsData[currentUsername].friends) ? friendsData[currentUsername].friends.length : 0;

        const stats = {
            messageCount,
            groupCount,
            friendCount,
            registeredAt: userProfiles[currentUsername]?.registeredAt || '-',
            lastIp: userProfiles[currentUsername]?.lastIp || '-',
            id: userProfiles[currentUsername]?.id || '-',
            profile: userProfiles[currentUsername] || {},
            panelSettings: userProfiles[currentUsername]?.panelSettings || {},
            preferences: userProfiles[currentUsername]?.preferences || {},
            isAdmin: isAdmin(currentUsername), // UI'da admin linki için
            isModerator: isModerator(currentUsername), // UI'da moderatör linki için
            is2faEnabled: userProfiles[currentUsername]?.is2faEnabled || false,
            blocked: userProfiles[currentUsername]?.blocked || [],
            canViewCustomPage: isAdmin(currentUsername) || hasPermission(currentUsername, 'canViewCustomPage') || (serverSettings.allowedCustomPageUsers && serverSettings.allowedCustomPageUsers.includes(currentUsername)),
            
            // Filter custom panels based on user roles
            globalCustomization: {
                panels: (serverSettings.customPanels || []).filter(panel => {
                    if (panel.status !== 'published') return false;
                    if (panel.visibility === 'public' || !panel.visibility) return true;
                    if (panel.visibility === 'roles') {
                        if (panel.allowedRoles && Array.isArray(panel.allowedRoles)) {
                            return panel.allowedRoles.some(allowedRole => getRoles(currentUsername).includes(allowedRole));
                        }
                        return false;
                    }
                    return true;
                }),
                shortcuts: serverSettings.customShortcuts || []
            }
        };
        socket.emit('user stats', stats);
    });

    // --- Oturum Yönetimi ---
    socket.on('user get sessions', () => {
        if (!currentUsername) return;
        const sessions = [];
        for (const [sid, session] of Object.entries(activeSessions)) {
            if (session.username === currentUsername) {
                sessions.push({
                    id: sid,
                    ip: session.ip,
                    userAgent: session.userAgent,
                    connectedAt: session.connectedAt,
                    isCurrent: sid === socket.id
                });
            }
        }
        socket.emit('user sessions', sessions);
    });

    socket.on('user revoke session', (sessionId) => {
        if (!currentUsername) return;
        const session = activeSessions[sessionId];
        if (session && session.username === currentUsername) {
            const targetSocket = io.sockets.sockets.get(sessionId);
            if (targetSocket) targetSocket.disconnect(true);
            delete activeSessions[sessionId];
            socket.emit('user session revoked');
        }
    });

    // ─── GALERİ ─────────────────────────────────────────────────────────────
    socket.on('user get gallery', () => {
        if (!currentUsername) return;
        if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
        socket.emit('user gallery', userProfiles[currentUsername].gallery || []);
    });

    socket.on('user add gallery image', ({ url, name }) => {
        if (!currentUsername || !url) return;
        if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
        if (!userProfiles[currentUsername].gallery) userProfiles[currentUsername].gallery = [];
        if (userProfiles[currentUsername].gallery.length >= 50) return;
        userProfiles[currentUsername].gallery.push({ url, name: name || '', addedAt: Date.now() });
        saveProfiles();
        socket.emit('user gallery updated', userProfiles[currentUsername].gallery);
    });

    socket.on('user delete gallery image', (idx) => {
        if (!currentUsername) return;
        const gallery = userProfiles[currentUsername]?.gallery;
        if (!gallery || idx < 0 || idx >= gallery.length) return;
        gallery.splice(idx, 1);
        saveProfiles();
        socket.emit('user gallery updated', gallery);
    });

    // ─── BOT / OTOMASYON ────────────────────────────────────────────────────
    socket.on('bots get data', () => {
        if (!isAdmin(currentUsername)) return;
        socket.emit('bots data', { automations: serverSettings.automations, botLog });
    });

    socket.on('bots save scheduled', (ann) => {
        if (!isAdmin(currentUsername)) return;
        if (!ann || !ann.message) return;
        const scheduled = serverSettings.automations.scheduled;
        const existing = scheduled.findIndex(a => a.id === ann.id);
        if (existing >= 0) {
            scheduled[existing] = { ...scheduled[existing], ...ann };
        } else {
            scheduled.push({ id: Date.now().toString(), ...ann, createdBy: currentUsername, active: true });
        }
        saveServerSettings();
        socket.emit('bots data', { automations: serverSettings.automations, botLog });
        addBotLog(`Zamanlanmış duyuru eklendi: "${ann.message.substring(0,40)}" — ${currentUsername}`);
    });

    socket.on('bots toggle scheduled', (id) => {
        if (!isAdmin(currentUsername)) return;
        const ann = serverSettings.automations.scheduled.find(a => a.id === id);
        if (ann) { ann.active = !ann.active; saveServerSettings(); }
        socket.emit('bots data', { automations: serverSettings.automations, botLog });
    });

    socket.on('bots delete scheduled', (id) => {
        if (!isAdmin(currentUsername)) return;
        serverSettings.automations.scheduled = serverSettings.automations.scheduled.filter(a => a.id !== id);
        saveServerSettings();
        socket.emit('bots data', { automations: serverSettings.automations, botLog });
    });

    socket.on('bots save mod rules', (rules) => {
        if (!isAdmin(currentUsername)) return;
        serverSettings.automations.modRules = { ...serverSettings.automations.modRules, ...rules };
        saveServerSettings();
        socket.emit('bots data', { automations: serverSettings.automations, botLog });
        addBotLog(`Oto-mod kuralları güncellendi — ${currentUsername}`);
    });

    // ─── ETKİNLİK TAKVİMİ ───────────────────────────────────────────────────
    socket.on('events get', () => {
        socket.emit('events list', siteEvents);
    });

    socket.on('events create', (ev) => {
        console.log(`[DEBUG events create] currentUsername="${currentUsername}" ev=${JSON.stringify(ev)}`);
        if (!currentUsername) { socket.emit('events error', 'Oturum bulunamadı, sayfayı yenile.'); return; }
        if (!ev || !ev.title) { socket.emit('events error', 'Başlık gerekli.'); return; }
        if (!ev.date) { socket.emit('events error', 'Tarih gerekli.'); return; }
        const newEvent = {
            id: Date.now().toString(),
            title: ev.title,
            desc: ev.desc || '',
            date: ev.date,
            time: ev.time || '',
            location: ev.location || '',
            maxAttendees: parseInt(ev.maxAttendees) || 0,
            attendees: [],
            createdBy: currentUsername,
            createdAt: new Date().toISOString(),
            color: ev.color || '#00a884'
        };
        siteEvents.push(newEvent);
        saveEvents();
        io.emit('events list', siteEvents);
        socket.emit('events created', newEvent.id);
        addLog('INFO', `${currentUsername} yeni etkinlik oluşturdu: "${ev.title}"`);
        console.log(`[ETKİNLİK] "${ev.title}" oluşturuldu — ${currentUsername}`);
    });

    socket.on('events join', (id) => {
        if (!currentUsername) return;
        const ev = siteEvents.find(e => e.id === id);
        if (!ev) return;
        if (ev.attendees.includes(currentUsername)) return;
        if (ev.maxAttendees > 0 && ev.attendees.length >= ev.maxAttendees) {
            socket.emit('events error', 'Etkinlik dolu!');
            return;
        }
        ev.attendees.push(currentUsername);
        saveEvents();
        io.emit('events list', siteEvents);
    });

    socket.on('events leave', (id) => {
        if (!currentUsername) return;
        const ev = siteEvents.find(e => e.id === id);
        if (!ev) return;
        ev.attendees = ev.attendees.filter(u => u !== currentUsername);
        saveEvents();
        io.emit('events list', siteEvents);
    });

    socket.on('events delete', (id) => {
        const ev = siteEvents.find(e => e.id === id);
        if (!ev) return;
        if (ev.createdBy !== currentUsername && !isAdmin(currentUsername)) return;
        siteEvents = siteEvents.filter(e => e.id !== id);
        saveEvents();
        io.emit('events list', siteEvents);
    });

    socket.on('user get backup codes', () => {
        if (!currentUsername) return;
        const codes = userProfiles[currentUsername]?.backupCodes || [];
        socket.emit('user backup codes', codes);
    });

    socket.on('user get login history', () => {
        if (!currentUsername) return;
        const history = userProfiles[currentUsername]?.loginHistory || [];
        socket.emit('user login history', history);
    });

    socket.on('user generate backup codes', () => {
        if (!currentUsername) return;
        const codes = Array.from({ length: 8 }, () =>
            Math.random().toString(36).substr(2, 4).toUpperCase() + '-' + Math.random().toString(36).substr(2, 4).toUpperCase()
        );
        if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
        userProfiles[currentUsername].backupCodes = codes.map(c => ({ code: c, used: false }));
        saveProfiles();
        socket.emit('user backup codes', codes);
        addLog('INFO', `${currentUsername} yedek kod oluşturdu.`);
    });

    socket.on('user use backup code', ({ code }) => {
        if (!currentUsername) return;
        const profile = userProfiles[currentUsername];
        if (!profile || !profile.backupCodes) return socket.emit('user 2fa error', 'Yedek kod bulunamadı.');
        const entry = profile.backupCodes.find(c => c.code === code && !c.used);
        if (entry) {
            entry.used = true;
            saveProfiles();
            socket.emit('user 2fa success', 'Yedek kod kullanıldı.');
        } else {
            socket.emit('user 2fa error', 'Geçersiz veya kullanılmış yedek kod.');
        }
    });

    socket.on('user revoke all sessions', () => {
        if (!currentUsername) return;
        for (const [sid, session] of Object.entries(activeSessions)) {
            if (session.username === currentUsername && sid !== socket.id) {
                const targetSocket = io.sockets.sockets.get(sid);
                if (targetSocket) targetSocket.disconnect(true);
                delete activeSessions[sid];
            }
        }
        socket.emit('user session revoked');
    });

    // --- 2FA ---
    socket.on('user generate 2fa', async () => {
        if (!currentUsername) return;
        if (userProfiles[currentUsername]?.is2faEnabled) {
            return socket.emit('user 2fa error', 'İki adımlı doğrulama zaten etkin.');
        }

        const secret = speakeasy.generateSecret({
            name: `SohbetmiEtsek (${currentUsername})`
        });

        // Store secret temporarily
        if (!userProfiles[currentUsername]) userProfiles[currentUsername] = {};
        userProfiles[currentUsername].tempTwoFactorSecret = secret.base32;
        saveProfiles();

        try {
            const dataUrl = await qrcode.toDataURL(secret.otpauth_url);
            socket.emit('user 2fa secret', {
                secret: secret.base32,
                qrCode: dataUrl
            });
        } catch (err) {
            console.error('QR Code generation error:', err);
            socket.emit('user 2fa error', 'QR kodu oluşturulurken bir hata oluştu.');
        }
    });

    socket.on('user verify and enable 2fa', ({ token, password }) => {
        if (!currentUsername) return;

        const profile = userProfiles[currentUsername];
        const userPassword = users[currentUsername];

        if (userPassword !== password) {
            return socket.emit('user 2fa error', 'Mevcut şifreniz yanlış.');
        }

        if (!profile || !profile.tempTwoFactorSecret) {
            return socket.emit('user 2fa error', 'Kurulum anahtarı bulunamadı. Lütfen tekrar deneyin.');
        }

        const verified = speakeasy.totp.verify({
            secret: profile.tempTwoFactorSecret,
            encoding: 'base32',
            token: token,
            window: 1
        });

        if (verified) {
            profile.is2faEnabled = true;
            profile.twoFactorSecret = profile.tempTwoFactorSecret;
            delete profile.tempTwoFactorSecret;
            saveProfiles();
            socket.emit('user 2fa success', 'İki adımlı doğrulama başarıyla etkinleştirildi!');
        } else {
            socket.emit('user 2fa error', 'Doğrulama kodu yanlış.');
        }
    });

    socket.on('user disable 2fa', ({ password }) => {
        if (!currentUsername) return;

        const profile = userProfiles[currentUsername];
        const userPassword = users[currentUsername];

        if (userPassword !== password) {
            return socket.emit('user 2fa error', 'Şifreniz yanlış.');
        }

        if (profile && profile.is2faEnabled) {
            profile.is2faEnabled = false;
            delete profile.twoFactorSecret;
            saveProfiles();
            socket.emit('user 2fa success', 'İki adımlı doğrulama devre dışı bırakıldı.');
        } else {
            socket.emit('user 2fa error', 'İki adımlı doğrulama zaten devre dışı.');
        }
    });

    socket.on('user export data', () => {
        if (!currentUsername) return;
        const exportData = {
            username: currentUsername,
            profile: userProfiles[currentUsername],
            friends: friendsData[currentUsername],
            groups: Object.values(groups).filter(g => g.members.includes(currentUsername)).map(g => ({ name: g.name, id: g.id })),
            exportedAt: new Date().toISOString()
        };
        socket.emit('user data ready', JSON.stringify(exportData, null, 2));
    });

    socket.on('change password', ({ oldPassword, newPassword }) => {
        if (!currentUsername) return;
        if (users[currentUsername] !== oldPassword) {
            return socket.emit('password changed', { success: false, message: 'Mevcut şifre yanlış.' });
        }
        if (!newPassword || newPassword.length < 4) {
            return socket.emit('password changed', { success: false, message: 'Yeni şifre çok kısa.' });
        }
        users[currentUsername] = newPassword;
        saveData();
        addLog('INFO', `${currentUsername} şifresini değiştirdi.`);
        socket.emit('password changed', { success: true, message: 'Şifre başarıyla değiştirildi.' });
    });

    socket.on('delete account', () => {
        socket.emit('user delete account'); // Mevcut handler'a yönlendir
    });

    socket.on('user delete account', () => {
        if (!currentUsername) return;
        
        if (users[currentUsername]) {
            // 1. Kullanıcı verilerini sil
            delete users[currentUsername];
            delete userProfiles[currentUsername];

            // 2. Gruplardan çıkar
            for (const gid in groups) {
                groups[gid].members = groups[gid].members.filter(m => m !== currentUsername);
            }

            // 3. Özel mesaj geçmişlerini temizle
            Object.keys(messageHistory).forEach(key => {
                if (key.split('-').includes(currentUsername)) {
                    delete messageHistory[key];
                }
            });

            // 4. Arkadaş listelerinden çıkar (Basit temizlik)
            // (Daha detaylı temizlik için friendsData üzerinde döngü gerekebilir ama şimdilik yeterli)
            delete friendsData[currentUsername];

            saveData(); saveProfiles(); saveGroups(); saveMessages(); saveFriends();
            addLog('WARN', `${currentUsername} kendi hesabını sildi.`);
            io.emit('user list', Object.keys(users)); // Herkese bildir
            socket.emit('account deleted');
        }
    });

    // --- Admin İşlemleri ---
    socket.on('admin get users', () => {
        if (!isModerator(currentUsername) && !hasPermission(currentUsername, 'canManageRoles') && !hasPermission(currentUsername, 'canViewUsers') && !hasPermission(currentUsername, 'canManageUsers')) return;

        const userList = Object.keys(users).map(u => ({
            username: u,
            id: userProfiles[u]?.id || '-',
            password: users[u],
            avatar: userProfiles[u]?.avatar || '',
            isOnline: Object.values(onlineUsers).includes(u),
            roles: getRoles(u),
            lastIp: userProfiles[u]?.lastIp || '-',
            lastUserAgent: userProfiles[u]?.lastUserAgent || '-',
            isBanned: userProfiles[u]?.isBanned || false,
            lastSeen: userProfiles[u]?.lastSeen || null,
            registeredAt: userProfiles[u]?.registeredAt || null,
            about: userProfiles[u]?.about || '',
            permissions: userProfiles[u]?.permissions || {}
        }));
        socket.emit('admin user list', userList);
    });

    socket.on('admin get stats', () => {
        if (!isModerator(currentUsername)) return;
        
        let totalMessages = 0;
        let messagesLast24h = 0;
        const twentyFourHoursAgo = Date.now() - (24 * 60 * 60 * 1000);

        const allMessages = Object.values(messageHistory).flat();
        totalMessages = allMessages.length;

        allMessages.forEach(msg => {
            const msgTimestamp = parseInt(msg.id.split('-')[0]);
            if (msgTimestamp >= twentyFourHoursAgo) {
                messagesLast24h++;
            }
        });

        let totalAdmins = 0;
        Object.keys(userProfiles).forEach(username => {
            if (getRoles(username).includes('admin')) {
                totalAdmins++;
            }
        });

        const stats = {
            totalUsers: Object.keys(users).length,
            onlineUsers: Object.keys(onlineUsers).length,
            totalGroups: Object.keys(groups).length,
            totalMessages: totalMessages,
            messagesLast24h: messagesLast24h,
            totalAdmins: totalAdmins,
            uptime: process.uptime(),
            memoryUsage: (1 - os.freemem() / os.totalmem()) * 100,
            recentLogs: systemLogs.slice(0, 5)
        };
        socket.emit('admin stats', stats);
    });

    socket.on('admin get server settings', () => {
        if (!isAdmin(currentUsername)) return;
        socket.emit('admin server settings', serverSettings);
    });

    socket.on('admin set maintenance mode', (enabled) => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        serverSettings.maintenanceMode = !!enabled;
        saveServerSettings();
        addLog('WARN', `${currentUsername} bakım modunu ${enabled ? 'AÇTI' : 'KAPATTI'}.`);
        // Notify all admins
        io.emit('admin server settings', serverSettings);
        // If turning on, kick all non-admin users
        if (enabled) {
            Object.keys(onlineUsers).forEach(socketId => {
                const user = onlineUsers[socketId];
                if (!isAdmin(user)) {
                    io.sockets.sockets.get(socketId)?.emit('maintenance kick');
                    io.sockets.sockets.get(socketId)?.disconnect(true);
                }
            });
        }
    });

    socket.on('admin set allow registration', (enabled) => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        serverSettings.allowRegistration = !!enabled;
        saveServerSettings();
        addLog('WARN', `${currentUsername} kayıt alımını ${enabled ? 'AÇTI' : 'KAPATTI'}.`);
        io.emit('admin server settings', serverSettings);
    });

    socket.on('admin set max file size', (sizeMB) => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        const size = parseInt(sizeMB);
        if (isNaN(size) || size <= 0) return;
        serverSettings.maxFileSizeMB = size;
        saveServerSettings();
        addLog('WARN', `${currentUsername} maksimum dosya boyutunu ${size}MB olarak ayarladı.`);
        io.emit('admin server settings', serverSettings);
    });

    socket.on('admin add custom page user', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        if (!serverSettings.allowedCustomPageUsers) serverSettings.allowedCustomPageUsers = [];
        if (!serverSettings.allowedCustomPageUsers.includes(targetUsername)) {
            serverSettings.allowedCustomPageUsers.push(targetUsername);
            saveServerSettings();
            io.emit('admin server settings', serverSettings);
        }
    });

    socket.on('admin remove custom page user', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        if (serverSettings.allowedCustomPageUsers) {
            serverSettings.allowedCustomPageUsers = serverSettings.allowedCustomPageUsers.filter(u => u !== targetUsername);
            saveServerSettings();
            io.emit('admin server settings', serverSettings);
        }
    });

    socket.on('admin add special day', (dayData) => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        if (!serverSettings.specialDays) serverSettings.specialDays = [];
        serverSettings.specialDays.push(dayData);
        saveServerSettings();
        io.emit('special days list', serverSettings.specialDays);
        addLog('INFO', `${currentUsername} yeni bir özel gün ekledi: ${dayData.name}`);
    });

    socket.on('admin delete special day', (index) => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        if (serverSettings.specialDays && serverSettings.specialDays[index]) {
            const removed = serverSettings.specialDays.splice(index, 1);
            saveServerSettings();
            io.emit('special days list', serverSettings.specialDays);
            addLog('INFO', `${currentUsername} özel günü sildi: ${removed[0].name}`);
        }
    });

    socket.on('admin update site design', (designData) => {
        if (!hasPermission(currentUsername, 'canManageSiteDesign') && !hasPermission(currentUsername, 'canManageServer')) return;
        serverSettings.siteDesign = designData;
        saveServerSettings();
        addLog('WARN', `${currentUsername} site tasarım ayarlarını güncelledi.`);
        socket.emit('admin action success', 'Site tasarımı güncellendi!');
    });

    socket.on('admin create backup', () => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        
        const backupData = {
            version: "1.0",
            timestamp: new Date().toISOString(),
            data: {
                users,
                userProfiles,
                messageHistory,
                groups,
                friendsData,
                serverSettings
            }
        };
        
        socket.emit('admin backup ready', JSON.stringify(backupData, null, 2));
        addLog('WARN', `${currentUsername} sistem yedeği indirdi.`);
    });

    socket.on('admin broadcast', (message) => {
        if (!hasPermission(currentUsername, 'canBroadcast')) return;
        io.emit('system broadcast', { message, from: currentUsername });
        addLog('INFO', `Admin duyurusu yayınlandı: ${message}`);
        socket.emit('admin action success', 'Duyuru başarıyla tüm çevrimiçi kullanıcılara gönderildi.');
    });

    socket.on('admin get groups', () => {
        if (!isModerator(currentUsername) && !hasPermission(currentUsername, 'canViewGroups') && !hasPermission(currentUsername, 'canDeleteGroup')) return;
        
        const groupList = Object.values(groups).map(g => ({
            id: g.id,
            name: g.name,
            memberCount: g.members ? g.members.length : 0,
            createdBy: g.createdBy,
            avatar: g.avatar
        }));
        socket.emit('admin group list', groupList);
    });

    socket.on('admin get logs', () => {
        if (!isModerator(currentUsername) && !hasPermission(currentUsername, 'canViewLogs')) return;
        socket.emit('admin log list', systemLogs);
    });

    socket.on('admin get online users', () => {
        if (!isModerator(currentUsername)) return;

        const onlineList = Object.values(activeSessions).map(session => {
            const profile = userProfiles[session.username] || {};
            return {
                ...session,
                avatar: profile.avatar || ''
            };
        });
        
        socket.emit('admin online users list', onlineList);
    });

    socket.on('admin get all users', () => {
        if (!isModerator(currentUsername)) return;
        const onlineSet = new Set(Object.values(onlineUsers));
        const allList = Object.keys(users).map(u => ({
            username: u,
            avatar: userProfiles[u]?.avatar || '',
            roles: getRoles(u),
            lastSeen: userProfiles[u]?.lastSeen || null,
            online: onlineSet.has(u)
        }));
        socket.emit('admin all users list', allList);
    });

    socket.on('admin get banned users', () => {
        if (!isModerator(currentUsername)) return;

        const bannedList = Object.keys(userProfiles)
            .filter(u => userProfiles[u].isBanned)
            .map(u => ({
                username: u,
                avatar: userProfiles[u].avatar || '',
                id: userProfiles[u].id || '-'
            }));
        
        socket.emit('admin banned users list', bannedList);
    });

    socket.on('admin clear logs', () => {
        if (!hasPermission(currentUsername, 'canManageServer')) return;
        systemLogs = [];
        addLog('WARN', `Loglar ${currentUsername} tarafından temizlendi.`);
        // Tell all admin clients to refresh their log view
        io.emit('admin logs cleared');
    });

    socket.on('admin delete group', (groupId) => {
        if (!hasPermission(currentUsername, 'canDeleteGroup')) return;
        
        if (groups[groupId]) {
            const groupName = groups[groupId].name;
            delete groups[groupId];
            if (messageHistory[groupId]) delete messageHistory[groupId];
            saveGroups();
            saveMessages(); 
            addLog('WARN', `${currentUsername}, "${groupName}" grubunu sildi.`);
            io.emit('group deleted', groupId);
            socket.emit('admin group deleted');
        }
    });

    socket.on('admin ban user', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canBan')) return;
        if (targetUsername === 'admin') return; // Ana admin yasaklanamaz
        if (userProfiles[targetUsername]) {
            userProfiles[targetUsername].isBanned = true;
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısını yasakladı.`);
            notifyFounder(`${targetUsername} banlandı (${currentUsername} tarafından)`, 'ban');
            
            // Çevrimiçiyse at
            const socketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
            if (socketId) {
                const targetSocket = io.sockets.sockets.get(socketId);
                if (targetSocket) {
                    targetSocket.emit('ban kick');
                    targetSocket.disconnect(true);
                }
            }
            io.emit('admin user list changed');
        }
    });

    socket.on('admin unban user', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canBan')) return;
        if (userProfiles[targetUsername]) {
            userProfiles[targetUsername].isBanned = false;
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısının yasağını kaldırdı.`);
            io.emit('admin user list changed');
        }
    });

    // Yeni: Rol ve İzin Güncelleme
    socket.on('admin update role', ({ targetUsername, roles, permissions }) => {
        if (!isAdmin(currentUsername) && !hasPermission(currentUsername, 'canManageRoles')) return;
        if (targetUsername === 'admin') return; // Ana admin değiştirilemez

        if (users[targetUsername] && userProfiles[targetUsername]) {
            userProfiles[targetUsername].roles = roles;
            delete userProfiles[targetUsername].role; // Eski tekil rolü temizle
            // Custom permissions for specific user override (optional, currently using role based)
            if (permissions) userProfiles[targetUsername].permissions = permissions;
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısının rollerini güncelledi: ${roles.join(', ')}`);
            io.emit('admin user list changed');
        }
    });

    socket.on('admin grant admin', (targetUsername) => {
        if (!isAdmin(currentUsername)) return;
        if (users[targetUsername] && userProfiles[targetUsername]) {
            const currentRoles = getRoles(targetUsername);
            if (!currentRoles.includes('admin')) currentRoles.push('admin');
            userProfiles[targetUsername].roles = currentRoles;
            if (!userProfiles[targetUsername].adminSettings) { // If settings don't exist at all
                userProfiles[targetUsername].adminSettings = {
                    theme: '#00a884',
                    defaultPage: 'dashboard',
                    widgets: { totalUsers: true, onlineUsers: true, totalGroups: true, totalMessages: true, memoryUsage: true, uptime: true, totalAdmins: true },
                    widgetOrder: [ 'totalUsers', 'onlineUsers', 'totalGroups', 'totalMessages', 'memoryUsage', 'uptime', 'totalAdmins' ],
                    layout: 'default',
                    backgroundPattern: 'none',
                    fontSize: 'medium',
                    fontFamily: 'segoe',
                    fontColor: '#111b21'
                };
            }
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısına admin yetkisi verdi.`);
            io.emit('admin user list changed'); // Tüm admin panellerini yenile
            const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
            const adminSettings = userProfiles[targetUsername]?.adminSettings || {};
            const staffSettings = userProfiles[targetUsername]?.staffSettings || {};
            if (targetSocketId) io.to(targetSocketId).emit('role update', { roles: userProfiles[targetUsername].roles, settings: adminSettings, permissions: getUserPermissions(targetUsername), staffSettings });
        }
    });

    socket.on('admin revoke admin', (targetUsername) => {
        if (!isAdmin(currentUsername)) return;
        if (targetUsername === 'admin') return; // Ana adminin yetkisi alınamaz
        if (users[targetUsername] && userProfiles[targetUsername] && isAdmin(targetUsername)) {
            userProfiles[targetUsername].roles = getRoles(targetUsername).filter(r => r !== 'admin');
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısının admin yetkisini aldı.`);
            io.emit('admin user list changed'); // Tüm admin panellerini yenile
            const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
            const staffSettings = userProfiles[targetUsername]?.staffSettings || {};
            if (targetSocketId) io.to(targetSocketId).emit('role update', { roles: userProfiles[targetUsername].roles, settings: {}, permissions: getUserPermissions(targetUsername), staffSettings });
        }
    });

    socket.on('admin grant moderator', (targetUsername) => {
        if (!isAdmin(currentUsername)) return;
        if (users[targetUsername] && userProfiles[targetUsername]) {
            const currentRoles = getRoles(targetUsername);
            if (!currentRoles.includes('moderator')) currentRoles.push('moderator');
            userProfiles[targetUsername].roles = currentRoles;
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısına moderatör yetkisi verdi.`);
            io.emit('admin user list changed');
            const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
            const staffSettings = userProfiles[targetUsername]?.staffSettings || {};
            if (targetSocketId) io.to(targetSocketId).emit('role update', { roles: userProfiles[targetUsername].roles, settings: {}, permissions: getUserPermissions(targetUsername), staffSettings });
        }
    });

    socket.on('admin revoke moderator', (targetUsername) => {
        if (!isAdmin(currentUsername)) return;
        if (users[targetUsername] && userProfiles[targetUsername] && getRoles(targetUsername).includes('moderator')) {
            userProfiles[targetUsername].roles = getRoles(targetUsername).filter(r => r !== 'moderator');
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısının moderatör yetkisini aldı.`);
            io.emit('admin user list changed');
            const targetSocketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
            const staffSettings = userProfiles[targetUsername]?.staffSettings || {};
            if (targetSocketId) io.to(targetSocketId).emit('role update', { roles: userProfiles[targetUsername].roles, settings: {}, permissions: getUserPermissions(targetUsername), staffSettings });
        }
    });

    // --- Custom Role Management ---
    socket.on('admin create role', ({ name, permissions, color }) => {
        if (!isAdmin(currentUsername)) return;
        if (!serverSettings.customRoles) serverSettings.customRoles = {};
        
        serverSettings.customRoles[name] = { permissions, color };
        saveServerSettings();
        addLog('INFO', `${currentUsername}, yeni bir rol oluşturdu: ${name}`);
        io.emit('admin server settings', serverSettings);
    });

    socket.on('admin reorder roles', (newOrder) => {
        if (!isAdmin(currentUsername)) return;
        if (!serverSettings.customRoles) return;

        const newCustomRoles = {};
        // Yeni sıraya göre objeyi yeniden oluştur
        newOrder.forEach(roleName => {
            if (serverSettings.customRoles[roleName]) {
                newCustomRoles[roleName] = serverSettings.customRoles[roleName];
            }
        });
        
        // Eksik kalan varsa (hata önleme) sona ekle
        for (const roleName in serverSettings.customRoles) {
            if (!newCustomRoles[roleName]) {
                newCustomRoles[roleName] = serverSettings.customRoles[roleName];
            }
        }

        serverSettings.customRoles = newCustomRoles;
        saveServerSettings();
        io.emit('admin server settings', serverSettings);
    });

    socket.on('admin delete role', (name) => {
        if (!isAdmin(currentUsername)) return;
        if (serverSettings.customRoles && serverSettings.customRoles[name]) {
            delete serverSettings.customRoles[name];
            saveServerSettings();
            addLog('WARN', `${currentUsername}, '${name}' rolünü sildi.`);
            io.emit('admin server settings', serverSettings);
        }
    });

    socket.on('admin save customization', (data) => {
        if (!isAdmin(currentUsername)) return;
    
        if (data.shortcuts) serverSettings.customShortcuts = data.shortcuts;
        if (data.panels) serverSettings.customPanels = data.panels;
        
        saveServerSettings();
        addLog('WARN', `${currentUsername} genel panel özelleştirmelerini güncelledi.`);
        io.emit('customization updated', {
            shortcuts: serverSettings.customShortcuts,
            panels: serverSettings.customPanels
        });
        socket.emit('admin action success', 'Özelleştirme ayarları kaydedildi.');
    });

    socket.on('admin reset password', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canManageUsers')) return;
        if (users[targetUsername]) {
            users[targetUsername] = '123456';
            if (!userProfiles[targetUsername]) userProfiles[targetUsername] = {};
            userProfiles[targetUsername].forcePasswordChange = true;
            saveData();
            saveProfiles();
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısının şifresini sıfırladı (123456).`);
            socket.emit('admin action success', `Şifre başarıyla sıfırlandı. Kullanıcı '123456' ile giriş yapınca değiştirmesi istenecek.`);
        }
    });

    socket.on('admin get chart data', (dateRange) => {
        if (!isAdmin(currentUsername)) return;

        let start, end;
        if (dateRange && dateRange.startDate && dateRange.endDate) {
            start = new Date(dateRange.startDate);
            end = new Date(dateRange.endDate);
        } else {
            // Varsayılan: Son 7 gün (UTC bazlı)
            const now = new Date();
            const todayUTC = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
            end = todayUTC;
            start = new Date(todayUTC);
            start.setDate(start.getDate() - 6);
        }

        // Filtreleme sınırlarını ayarla (UTC)
        const filterStart = new Date(start); // 00:00 UTC
        const filterEnd = new Date(end);
        filterEnd.setUTCHours(23, 59, 59, 999); // Günün sonu

        // 1. Mesaj aktivitesi
        const messageCountsByDay = {};
        const registrationCountsByDay = {};
        
        for (let d = new Date(filterStart); d <= filterEnd; d.setUTCDate(d.getUTCDate() + 1)) {
            const dayStr = d.toISOString().split('T')[0];
            messageCountsByDay[dayStr] = 0;
            registrationCountsByDay[dayStr] = 0;
        }

        Object.values(messageHistory).flat().forEach(msg => {
            const msgDate = new Date(parseInt(msg.id.split('-')[0]));
            if (msgDate >= filterStart && msgDate <= filterEnd) {
                const day = msgDate.toISOString().split('T')[0];
                if (messageCountsByDay[day] !== undefined) {
                    messageCountsByDay[day]++;
                }
            }
        });

        // 2. Kullanıcı kayıtları
        Object.values(userProfiles).forEach(profile => {
            if (profile.registeredAt) {
                const regDate = new Date(profile.registeredAt);
                if (regDate >= filterStart && regDate <= filterEnd) {
                    const day = regDate.toISOString().split('T')[0];
                    if (registrationCountsByDay[day] !== undefined) {
                        registrationCountsByDay[day]++;
                    }
                }
            }
        });

        // 3. En aktif kullanıcılar (Top 5 - Seçilen aralıkta)
        const userMessageCounts = {};
        Object.values(messageHistory).flat().forEach(msg => {
            const msgDate = new Date(parseInt(msg.id.split('-')[0]));
            if (msgDate >= filterStart && msgDate <= filterEnd) {
                if (msg.from) userMessageCounts[msg.from] = (userMessageCounts[msg.from] || 0) + 1;
            }
        });
        const topUsers = Object.entries(userMessageCounts).sort(([, a], [, b]) => b - a).slice(0, 5);

        // 4. En aktif gruplar (Top 5 - Seçilen aralıkta)
        const groupMessageCounts = {};
        Object.keys(messageHistory).forEach(key => {
            if (key.startsWith('group-') && groups[key]) {
                const msgs = messageHistory[key] || [];
                const count = msgs.filter(m => {
                    const d = new Date(parseInt(m.id.split('-')[0]));
                    return d >= filterStart && d <= filterEnd;
                }).length;
                if (count > 0) groupMessageCounts[groups[key].name] = count;
            }
        });
        const topGroups = Object.entries(groupMessageCounts).sort(([, a], [, b]) => b - a).slice(0, 5);

        socket.emit('admin chart data', { dailyMessages: Object.entries(messageCountsByDay).sort(([a], [b]) => new Date(a) - new Date(b)), dailyRegistrations: Object.entries(registrationCountsByDay).sort(([a], [b]) => new Date(a) - new Date(b)), topUsers, topGroups });
    });

    socket.on('admin get user chats', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canViewMessages')) return; // Mesaj görüntüleme izni eklenebilir, şimdilik mod yetkisi

        const userChats = [];
        Object.keys(messageHistory).forEach(key => {
            const msgs = messageHistory[key];
            if (!msgs || msgs.length === 0) return;

            if (key.startsWith('group-')) {
                // Grup sohbeti
                if (groups[key] && groups[key].members.includes(targetUsername)) {
                    userChats.push({
                        id: key,
                        name: groups[key].name,
                        avatar: groups[key].avatar || '',
                        isGroup: true,
                        lastMessage: msgs[msgs.length - 1]
                    });
                }
            } else {
                // Özel sohbet
                const usersInChat = key.split('-');
                if (usersInChat.includes(targetUsername)) {
                    const otherUser = usersInChat.find(u => u !== targetUsername);
                    userChats.push({
                        id: key,
                        name: otherUser,
                        avatar: userProfiles[otherUser]?.avatar || '',
                        isGroup: false,
                        lastMessage: msgs[msgs.length - 1]
                    });
                }
            }
        });
        socket.emit('admin user chat list', { username: targetUsername, chats: userChats });
    });

    socket.on('admin get chat history', (chatId) => {
        if (!hasPermission(currentUsername, 'canViewMessages')) return;
        const history = messageHistory[chatId] || [];
        socket.emit('admin chat history', history);
    });

    socket.on('admin delete user', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canManageUsers')) return;
        if (targetUsername === 'admin') return; // Ana admin silinemez

        if (users[targetUsername]) {
            // Diğer adminlerin silinmesini engelle
            if (isAdmin(targetUsername)) {
                socket.emit('admin error', 'Admin yetkisine sahip bir kullanıcı silinemez. Önce yetkisini almalısınız.');
                return;
            }
            // 1. Kullanıcı verilerini sil
            delete users[targetUsername];
            delete userProfiles[targetUsername];

            // 2. Gruplardan çıkar
            for (const gid in groups) {
                groups[gid].members = groups[gid].members.filter(m => m !== targetUsername);
            }

            // 3. Özel mesaj geçmişlerini temizle
            Object.keys(messageHistory).forEach(key => {
                if (key.split('-').includes(targetUsername)) {
                    delete messageHistory[key];
                }
            });

            // 4. Çevrimiçiyse at
            const socketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
            if (socketId) {
                const targetSocket = io.sockets.sockets.get(socketId);
                if (targetSocket) targetSocket.disconnect(true);
                delete onlineUsers[socketId];
            }

            saveData(); saveProfiles(); saveGroups(); saveMessages();
            addLog('ERROR', `${currentUsername}, ${targetUsername} kullanıcısını sildi.`);
            io.emit('user list', Object.keys(users)); // Herkese bildir
            socket.emit('admin user deleted'); // Admine bildir
        }
    });

    // --- Yeni Admin İşlemleri ---
    socket.on('admin kick user', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canBan')) return;
        if (targetUsername === 'admin') return;

        const socketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
        if (socketId) {
            const targetSocket = io.sockets.sockets.get(socketId);
            if (targetSocket) {
                targetSocket.emit('force disconnect', 'Yönetici tarafından oturumunuz sonlandırıldı.');
                targetSocket.disconnect(true);
                addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısını attı (kick).`);
                socket.emit('admin action success', 'Kullanıcı başarıyla atıldı.');
                io.emit('admin user list changed');
            }
        } else {
            socket.emit('admin error', 'Kullanıcı çevrimiçi değil.');
        }
    });

    socket.on('admin warn user', (data) => {
        if (!isModerator(currentUsername)) return;
        const targetUsername = data.targetUsername || data.username;
        const message = data.message || data.reason || '';
        const severity = data.severity || 'medium';
        const by = data.by || currentUsername;
        const date = data.date || new Date().toISOString();

        // Uyarıyı kullanıcı profiline kaydet
        if (userProfiles[targetUsername]) {
            if (!userProfiles[targetUsername].warnings) userProfiles[targetUsername].warnings = [];
            userProfiles[targetUsername].warnings.push({ username: targetUsername, message, reason: message, severity, by, date });
            saveProfiles();
        }

        // Çevrimiçiyse bildir
        const socketId = Object.keys(onlineUsers).find(id => onlineUsers[id] === targetUsername);
        if (socketId) {
            io.to(socketId).emit('system broadcast', { message: `⚠️ UYARI: ${message}`, from: 'Sistem' });
        }
        addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısına uyarı gönderdi: ${message}`);
        socket.emit('admin action success', 'Uyarı gönderildi ve kaydedildi.');
    });

    socket.on('admin get warnings', () => {
        if (!isModerator(currentUsername)) return;
        const allWarnings = [];
        for (const [username, profile] of Object.entries(userProfiles)) {
            if (profile.warnings && profile.warnings.length > 0) {
                profile.warnings.forEach((w, i) => {
                    allWarnings.push({ ...w, username, _user: username, _index: i });
                });
            }
        }
        allWarnings.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
        socket.emit('admin warnings list', allWarnings);
    });

    socket.on('admin remove warning', ({ username, index }) => {
        if (!isAdmin(currentUsername)) return;
        const target = username;
        if (userProfiles[target] && userProfiles[target].warnings) {
            if (index >= 0 && index < userProfiles[target].warnings.length) {
                userProfiles[target].warnings.splice(index, 1);
                saveProfiles();
                addLog('INFO', `${currentUsername}, ${target} kullanıcısının bir uyarısını sildi.`);
                socket.emit('admin action success', 'Uyarı silindi.');
            }
        }
    });

    socket.on('admin reset avatar', (targetUsername) => {
        if (!hasPermission(currentUsername, 'canManageUsers')) return;
        if (userProfiles[targetUsername]) {
            userProfiles[targetUsername].avatar = '';
            saveProfiles();
            io.emit('profile update', { username: targetUsername, avatar: '' });
            addLog('WARN', `${currentUsername}, ${targetUsername} kullanıcısının avatarını sıfırladı.`);
            socket.emit('admin action success', 'Avatar sıfırlandı.');
            io.emit('admin user list changed');
        }
    });

    socket.on('admin update user info', ({ targetUsername, data }) => {
        if (!hasPermission(currentUsername, 'canManageUsers')) return;
        if (userProfiles[targetUsername]) {
            if (data.about !== undefined) userProfiles[targetUsername].about = data.about;
            saveProfiles();
            io.emit('profile update', { username: targetUsername, ...data });
            addLog('INFO', `${currentUsername}, ${targetUsername} kullanıcısının bilgilerini güncelledi.`);
            socket.emit('admin action success', 'Kullanıcı bilgileri güncellendi.');
            io.emit('admin user list changed');
        }
    });

    // --- Özel Sayfa Ortak Veri İşlemleri ---
    socket.on('get custom page data', () => {
        if (isAdmin(currentUsername) || hasPermission(currentUsername, 'canViewCustomPage') || (serverSettings.allowedCustomPageUsers && serverSettings.allowedCustomPageUsers.includes(currentUsername))) {
            if (!serverSettings.customPageData) serverSettings.customPageData = {};
            socket.emit('custom page data', serverSettings.customPageData);
        }
    });

    socket.on('update custom page data', (data) => {
        if (isAdmin(currentUsername) || hasPermission(currentUsername, 'canViewCustomPage') || (serverSettings.allowedCustomPageUsers && serverSettings.allowedCustomPageUsers.includes(currentUsername))) {
            // Mevcut veriyi al
            const currentData = serverSettings.customPageData || {};
            
            // Yeni veriyi mevcut verinin üzerine yaz (Merge)
            // Not: data içindeki undefined alanlar mevcut veriyi ezmez
            serverSettings.customPageData = Object.assign({}, currentData, data);
            
            // Veri bütünlüğü kontrolü: Dizilerin kaybolmadığından emin ol
            if (!Array.isArray(serverSettings.customPageData.todos)) {
                serverSettings.customPageData.todos = (currentData.todos && Array.isArray(currentData.todos)) ? currentData.todos : [];
            }
            if (!Array.isArray(serverSettings.customPageData.weatherCities)) {
                serverSettings.customPageData.weatherCities = (currentData.weatherCities && Array.isArray(currentData.weatherCities)) ? currentData.weatherCities : ['Istanbul', 'Ankara', 'Izmir'];
            }
            if (!Array.isArray(serverSettings.customPageData.notes)) {
                serverSettings.customPageData.notes = Array.isArray(currentData.notes) ? currentData.notes : [];
            }
            if (data.galleryImages) {
                serverSettings.customPageData.galleryImages = Array.isArray(data.galleryImages) ? data.galleryImages : [];
                fs.writeFileSync(GALLERY_FILE, JSON.stringify(serverSettings.customPageData.galleryImages, null, 2), 'utf8'); // Galeri verilerini dosyaya kaydet
            }
            if (!Array.isArray(serverSettings.customPageData.notes)) {
                serverSettings.customPageData.notes = Array.isArray(currentData.notes) ? currentData.notes : [];
            }
            if (!Array.isArray(serverSettings.customPageData.countdowns)) {
                serverSettings.customPageData.countdowns = Array.isArray(currentData.countdowns) ? currentData.countdowns : [];
            }

            console.log(`Özel sayfa verileri güncellendi (${currentUsername})`);
            saveServerSettings();
            // Herkese yay
            io.emit('custom page data', serverSettings.customPageData);
        } else {
            socket.emit('admin error', 'Bu işlem için yetkiniz yok.');
        }
    });

    // --- QR Kod ile Giriş İşlemleri ---
    socket.on('get login qr', async () => {
        // Benzersiz bir token oluştur
        const token = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
        qrLoginSessions[token] = socket.id;
        try {
            const url = await qrcode.toDataURL(token);
            socket.emit('login qr', { url, token });
        } catch (e) {
            console.error('QR Code Error:', e);
        }
    });

    socket.on('scan login qr', (token) => {
        if (!currentUsername) return;
        const targetSocketId = qrLoginSessions[token];
        if (targetSocketId) {
            io.to(targetSocketId).emit('qr login success', currentUsername);
            delete qrLoginSessions[token];
            socket.emit('admin action success', 'Cihaz başarıyla bağlandı.');
        } else {
            socket.emit('admin error', 'Geçersiz veya süresi dolmuş QR kodu.');
        }
    });

    // --- Founder: Analytics ---
    socket.on('founder get analytics', () => {
        if (!isFounder(currentUsername)) return;

        const totalUsers = Object.keys(users).length;

        // Bu hafta kayıt olanlar (joinDate)
        const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const newUsers = Object.values(userProfiles).filter(p => p.joinDate && new Date(p.joinDate).getTime() > oneWeekAgo).length;

        // Toplam mesaj sayısı
        let totalMessages = 0;
        for (const room in messageHistory) {
            if (Array.isArray(messageHistory[room])) totalMessages += messageHistory[room].length;
        }

        // Son 7 günün mesaj dağılımı
        const dailyMessages = [];
        for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const dayStr = d.toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric' });
            const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
            const dayEnd = dayStart + 86400000;
            let count = 0;
            for (const room in messageHistory) {
                if (Array.isArray(messageHistory[room])) {
                    count += messageHistory[room].filter(m => {
                        const t = m.timestamp ? new Date(m.timestamp).getTime() : 0;
                        return t >= dayStart && t < dayEnd;
                    }).length;
                }
            }
            dailyMessages.push({ date: dayStr, count });
        }

        // Saatlik aktivite (tüm mesajlar)
        const hourCounts = Array(24).fill(0);
        for (const room in messageHistory) {
            if (Array.isArray(messageHistory[room])) {
                messageHistory[room].forEach(m => {
                    if (m.timestamp) {
                        const h = new Date(m.timestamp).getHours();
                        hourCounts[h]++;
                    }
                });
            }
        }
        const hourlyActivity = hourCounts.map((count, hour) => ({ hour, count }));

        // Kullanıcı büyüme (son 7 gün, kümülatif)
        const sortedJoins = Object.values(userProfiles)
            .filter(p => p.joinDate)
            .map(p => new Date(p.joinDate).getTime())
            .sort((a, b) => a - b);
        const userGrowth = [];
        for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
            const dayStr = d.toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric' });
            const total = sortedJoins.filter(t => t < dayEnd).length || totalUsers;
            userGrowth.push({ date: dayStr, total });
        }

        // Rol dağılımı
        const roleDist = { Kullanıcı: 0, Personel: 0, Moderatör: 0, Admin: 0, Kurucu: 0 };
        Object.keys(users).forEach(uname => {
            const roles = getRoles(uname);
            if (roles.includes('founder')) roleDist['Kurucu']++;
            else if (roles.includes('admin')) roleDist['Admin']++;
            else if (roles.includes('moderator')) roleDist['Moderatör']++;
            else if (roles.includes('staff')) roleDist['Personel']++;
            else roleDist['Kullanıcı']++;
        });

        socket.emit('founder analytics', {
            totalUsers,
            newUsers,
            totalMessages,
            avgSession: '—',
            dailyMessages,
            hourlyActivity,
            userGrowth,
            roleDist
        });
    });

    // --- Founder: All Users ---
    socket.on('founder get all users', () => {
        if (!isFounder(currentUsername)) return;
        const onlineSet = new Set(Object.values(onlineUsers));
        const result = Object.keys(users).map(username => {
            const profile = userProfiles[username] || {};
            const roles = getRoles(username);
            const primaryRole = roles.includes('founder') ? 'founder'
                : roles.includes('admin') ? 'admin'
                : roles.includes('moderator') ? 'moderator'
                : roles.includes('staff') ? 'staff'
                : 'user';
            // Count messages
            let msgCount = 0;
            for (const room in messageHistory) {
                const msgs = messageHistory[room];
                if (Array.isArray(msgs)) msgCount += msgs.filter(m => m.from === username || m.username === username).length;
            }
            return {
                username,
                role: primaryRole,
                roles,
                online: onlineSet.has(username),
                banned: profile.banned || false,
                joinDate: profile.joinDate || null,
                lastLogin: profile.lastLogin || null,
                registeredAt: profile.registeredAt || profile.joinDate || null,
                lastIp: profile.lastIp || null,
                lastUserAgent: profile.lastUserAgent || null,
                lastSeen: profile.lastSeen || null,
                messageCount: msgCount,
                avatar: profile.avatar || '',
                about: profile.about || ''
            };
        });
        socket.emit('founder all users', result);
    });

    // --- Founder: Edit User ---
    socket.on('founder edit user', ({ username, role, newPassword }) => {
        if (!isFounder(currentUsername)) return;
        if (!users[username]) return;
        if (!userProfiles[username]) userProfiles[username] = {};
        userProfiles[username].roles = [role];
        delete userProfiles[username].role;
        if (newPassword && newPassword.trim()) {
            users[username] = newPassword.trim();
        }
        saveData();
        addLog('WARN', `Founder edited user '${username}': role=${role}`);
    });

    // --- Founder Panel Stats ---
    socket.on('founder get stats', () => {
        if (!isFounder(currentUsername)) return;
        
        const uptimeSeconds = process.uptime();
        const h = Math.floor(uptimeSeconds / 3600);
        const m = Math.floor((uptimeSeconds % 3600) / 60);
        const s = Math.floor(uptimeSeconds % 60);
        const uptimeStr = `${h}s ${m}dk ${s}sn`;

        const usedMem = os.totalmem() - os.freemem();
        const ramPercent = Math.round((usedMem / os.totalmem()) * 100);
        
        // CPU yükü tahmini (Basit)
        const cpuPercent = Math.round(os.loadavg()[0] * 10) || Math.floor(Math.random() * 10); 

        const today = new Date().toDateString();
        let todayMessages = 0;
        for (const msgs of Object.values(messageHistory)) {
            for (const msg of msgs) {
                if (msg.timestamp && new Date(msg.timestamp).toDateString() === today) todayMessages++;
            }
        }

        socket.emit('founder stats update', {
            cpu: cpuPercent,
            ram: ramPercent,
            uptime: uptimeStr,
            sockets: io.sockets.sockets.size,
            sessionId: SERVER_SESSION_ID,
            totalUsers: Object.keys(users).length,
            activeRooms: Object.keys(groups).length,
            todayMessages
        });
    });

    // --- Founder Get Online Users ---
    socket.on('founder get online users', () => {
        if (!isFounder(currentUsername)) return;
        const onlineList = Object.values(onlineUsers).map(u => ({
            username: u,
            avatar: (userProfiles[u] && userProfiles[u].avatar) || ''
        }));
        socket.emit('founder online users', onlineList);
    });

    // --- Founder Get Logs ---
    socket.on('founder get logs', ({ limit = 200 } = {}) => {
        if (!isFounder(currentUsername)) return;
        socket.emit('founder logs', systemLogs.slice(0, limit));
    });

    // --- Founder Toggle Live Log ---
    socket.on('founder toggle live log', ({ active }) => {
        if (!isFounder(currentUsername)) return;
        if (active) {
            logStreamingSockets.add(socket.id);
        } else {
            logStreamingSockets.delete(socket.id);
        }
    });

    // --- Founder Get Rooms ---
    socket.on('founder get rooms', () => {
        if (!isFounder(currentUsername)) return;
        const rooms = Object.values(groups).map(g => {
            const history = messageHistory[g.id] || [];
            const lastMsg = history.length ? history[history.length - 1].timestamp : null;
            return {
                id: g.id,
                name: g.name,
                users: g.members || [],
                messageCount: history.length,
                lastMessage: lastMsg,
                createdBy: g.createdBy || ''
            };
        });
        socket.emit('founder rooms', rooms);
    });

    // --- Founder Close Room ---
    socket.on('founder close room', ({ room }) => {
        if (!isFounder(currentUsername)) return;
        const group = Object.values(groups).find(g => g.name === room || g.id === room);
        if (group) {
            delete groups[group.id];
            delete messageHistory[group.id];
            saveData();
        }
    });

    // --- Founder Get Room History ---
    socket.on('founder get room history', ({ room, limit = 50 }) => {
        if (!isFounder(currentUsername)) return;
        const group = Object.values(groups).find(g => g.name === room || g.id === room);
        let msgs = [];
        if (group) {
            msgs = (messageHistory[group.id] || []).slice(-limit);
        } else {
            // DM geçmişi ara
            const key = Object.keys(messageHistory).find(k => k === room);
            if (key) msgs = messageHistory[key].slice(-limit);
        }
        socket.emit('founder room history', { room, messages: msgs });
    });

    // --- Founder Panel Commands ---
    socket.on('founder command', cmd => {
        // This is a privileged command, ensure it's the founder.
        if (!isFounder(currentUsername)) {
            socket.emit('founder terminal output', { message: 'ERROR: Access Denied. You are not the founder.', type: 'error' });
            return;
        }

        const parts = cmd.trim().split(' ');
        const command = parts[0].toLowerCase();
        const args = parts.slice(1);

        switch (command) {
            case 'login':
                if (args[0] && args[0].toLowerCase() === 'as' && args[1]) {
                    const targetUsername = args.slice(1).join(' ');
                    if (users[targetUsername]) {
                        const url = `/choice?username=${encodeURIComponent(targetUsername)}`;
                        socket.emit('founder redirect', url);
                        socket.emit('founder terminal output', { message: `Login URL for ${targetUsername} generated.`, type: 'success' });
                    } else {
                        socket.emit('founder terminal output', { message: `Error: User '${targetUsername}' not found.`, type: 'error' });
                    }
                } else {
                    socket.emit('founder terminal output', { message: `Invalid command. Usage: login as <username>`, type: 'error' });
                }
                break;
            
            case 'help':
                const helpText = `
[SİSTEM KOMUTLARI]
  help                - Bu yardım menüsünü gösterir.
  clear               - Terminal ekranını temizler. (İstemci tarafı)
  login as <user>     - Belirtilen kullanıcı olarak giriş yapar.
  kick <user>         - Belirtilen kullanıcıyı sunucudan atar.
  kick all            - Kurucu dışındaki tüm kullanıcıları atar.
  restart             - Sunucuyu yeniden başlatmayı simüle eder.

[YÖNETİM KOMUTLARI]
  maintenance <on|off> - Bakım modunu açar veya kapatır.
  clear logs          - Sunucu loglarını temizler.
  logs stream         - Sunucu loglarını canlı olarak terminale akıtır.

[VERİ KOMUTLARI]
  show passwords      - Tüm kullanıcı adlarını ve şifrelerini listeler.
  cat <dosya_adı>     - Sunucudaki bir veri dosyasını okur (örn: users.json).
`;
                socket.emit('founder terminal output', { message: helpText.trim(), type: 'system' });
                break;

            case 'maintenance':
                if (args[0] === 'on') {
                    serverSettings.maintenanceMode = true;
                    saveServerSettings();
                    addLog('WARN', `${currentUsername} (Founder) enabled maintenance mode.`);
                    io.emit('admin server settings', serverSettings);
                    socket.emit('founder terminal output', { message: 'Maintenance mode enabled.', type: 'success' });
                } else if (args[0] === 'off') {
                    serverSettings.maintenanceMode = false;
                    saveServerSettings();
                    addLog('WARN', `${currentUsername} (Founder) disabled maintenance mode.`);
                    io.emit('admin server settings', serverSettings);
                    socket.emit('founder terminal output', { message: 'Maintenance mode disabled.', type: 'success' });
                } else {
                    socket.emit('founder terminal output', { message: 'Usage: maintenance <on|off>', type: 'error' });
                }
                break;

            case 'clear':
                if (args[0] === 'logs') {
                    // Create the log entry without adding it to the main log array
                    const logEntry = {
                        timestamp: new Date().toISOString(),
                        level: 'WARN',
                        message: `Logs cleared by ${currentUsername} (Founder).`
                    };
                    // Stream this specific log entry to any listening founder panels
                    if (logStreamingSockets.size > 0) {
                        logStreamingSockets.forEach(socketId => {
                            const targetSocket = io.sockets.sockets.get(socketId);
                            if (targetSocket) {
                                targetSocket.emit('founder log entry', logEntry);
                            }
                        });
                    }
                    systemLogs = [];
                    io.emit('admin logs cleared');
                    socket.emit('founder terminal output', { message: 'System logs cleared.', type: 'success' });
                } else {
                     socket.emit('founder terminal output', { message: 'Invalid command. Did you mean "clear logs"?', type: 'error' });
                }
                break;
            
            case 'logs':
                if (args[0] === 'stream') {
                    if (logStreamingSockets.has(socket.id)) {
                        logStreamingSockets.delete(socket.id);
                        socket.emit('founder terminal output', { message: 'Log stream stopped.', type: 'warn' });
                        socket.emit('log stream state', { streaming: false });
                    } else {
                        logStreamingSockets.add(socket.id);
                        socket.emit('founder terminal output', { message: 'Log stream started. Waiting for new logs...', type: 'success' });
                        socket.emit('log stream state', { streaming: true });
                    }
                } else {
                    socket.emit('founder terminal output', { message: 'Usage: logs stream', type: 'error' });
                }
                break;
            
            case 'restart':
                addLog('WARN', `Server restart initiated by ${currentUsername} (Founder).`);
                socket.emit('founder terminal output', { message: 'Simulating server restart... (This is a simulation, server will not actually restart)', type: 'warn' });
                // In a real scenario: process.exit();
                break;

            case 'show':
                if (args[0] === 'passwords') {
                    let output = '--- User Credentials ---\n';
                    for (const user in users) {
                        output += `${user}: ${users[user]}\n`;
                    }
                    socket.emit('founder terminal output', { message: output, type: 'info' });
                } else {
                    socket.emit('founder terminal output', { message: 'Invalid command. Did you mean "show passwords"?', type: 'error' });
                }
                break;

            case 'cat':
                if (args[0]) {
                    const fileName = args[0];
                    // Basit güvenlik kontrolü: Üst dizinlere erişimi engelle
                    if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
                         socket.emit('founder terminal output', { message: 'Error: Invalid filename. Access denied.', type: 'error' });
                         return;
                    }
                    
                    const filePath = path.join(__dirname, fileName);
                    if (fs.existsSync(filePath)) {
                        fs.readFile(filePath, 'utf8', (err, data) => {
                            if (err) {
                                socket.emit('founder terminal output', { message: `Error reading file: ${err.message}`, type: 'error' });
                            } else {
                                // Çok uzun dosyaları kısalt
                                const displayData = data.length > 2000 ? data.substring(0, 2000) + '... (truncated)' : data;
                                socket.emit('founder terminal output', { message: `--- ${fileName} ---\n${displayData}`, type: 'info' });
                            }
                        });
                    } else {
                        socket.emit('founder terminal output', { message: `Error: File '${fileName}' not found.`, type: 'error' });
                    }
                } else {
                    socket.emit('founder terminal output', { message: 'Usage: cat <filename>', type: 'error' });
                }
                break;

            case 'kick':
                if (args[0] === 'all') {
                    let kickedCount = 0;
                    io.sockets.sockets.forEach((targetSocket) => {
                        const targetUsername = onlineUsers[targetSocket.id];
                        // Don't kick the founder
                        if (targetUsername && targetUsername !== currentUsername) {
                            targetSocket.emit('force disconnect', 'Yönetici tarafından sunucuyla bağlantınız kesildi.');
                            targetSocket.disconnect(true);
                            kickedCount++;
                        }
                    });
                    const message = `${kickedCount} kullanıcı sunucudan atıldı.`;
                    addLog('WARN', `${currentUsername} (Founder) issued a 'kick all' command. ${message}`);
                    socket.emit('founder terminal output', { message: message, type: 'success' });
                } else if (args.length > 0) {
                    const targetUsername = args.join(' ');
                    let kickedCount = 0;
                    const targetSocketIds = Object.keys(onlineUsers).filter(id => onlineUsers[id] === targetUsername);

                    if (targetSocketIds.length > 0) {
                        targetSocketIds.forEach(id => {
                            const targetSocket = io.sockets.sockets.get(id);
                            if (targetSocket) {
                                targetSocket.emit('force disconnect', 'Yönetici tarafından sunucuyla bağlantınız kesildi.');
                                targetSocket.disconnect(true);
                                kickedCount++;
                            }
                        });
                        addLog('WARN', `${currentUsername} (Founder) kicked user '${targetUsername}'.`);
                        socket.emit('founder terminal output', { message: `User '${targetUsername}' kicked.`, type: 'success' });
                    } else {
                        socket.emit('founder terminal output', { message: `User '${targetUsername}' not found online.`, type: 'error' });
                    }
                } else {
                    socket.emit('founder terminal output', { message: 'Usage: kick <username> or kick all', type: 'error' });
                }
                break;

            default:
                socket.emit('founder terminal output', { message: `Command not found: ${command}. Type 'help' for a list of commands.`, type: 'error' });
                break;
        }
    });

    // ── Ekip Paneli Socket Olayları ────────────────────────

    // Yardımcı: tüm çevrimiçi ekip üyelerine emit et
    function broadcastToStaff(event, data) {
        for (const [sid, sess] of Object.entries(activeSessions)) {
            if (sess.username && (isModerator(sess.username) || isFounder(sess.username))) {
                const s = io.sockets.sockets.get(sid);
                if (s) s.emit(event, data);
            }
        }
    }

    socket.on('staff get role', () => {
        if (!currentUsername) return;
        const role = isFounder(currentUsername) ? 'founder' : (isAdmin(currentUsername) ? 'admin' : 'moderator');
        socket.emit('staff role info', { role, username: currentUsername });
    });

    socket.on('staff get chat history', ({ channel = 'genel' } = {}) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        const ch = staffChannels[channel] || staffChannels.genel;
        socket.emit('staff chat history', { channel, messages: ch.messages.slice(-80) });
    });

    socket.on('staff chat message', ({ text, channel = 'genel', image } = {}) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        if (!text?.trim() && !image) return;
        const ch = staffChannels[channel] || staffChannels.genel;
        const role = isFounder(currentUsername) ? 'founder' : (isAdmin(currentUsername) ? 'admin' : 'moderator');
        // @mention tespiti
        const mentions = [];
        if (text) {
            const reg = /@([^\s@]+)/g; let m;
            while ((m = reg.exec(text)) !== null) mentions.push(m[1]);
        }
        const msg = {
            id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
            username: currentUsername,
            role,
            text: (text || '').trim().substring(0, 500),
            avatar: userProfiles[currentUsername]?.avatar || '',
            date: new Date().toISOString(),
            channel,
            reactions: {},
            mentions,
            image: image ? image.substring(0, 600000) : null
        };
        ch.messages.push(msg);
        if (ch.messages.length > 100) ch.messages.shift();
        broadcastToStaff('staff chat message', msg);
        // Mention bildirimleri
        mentions.forEach(user => {
            const tSock = Object.keys(onlineUsers).find(id => onlineUsers[id] === user);
            if (tSock && user !== currentUsername) {
                io.to(tSock).emit('staff mention', { from: currentUsername, channel, msgId: msg.id });
            }
        });
    });

    socket.on('staff get news', () => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        socket.emit('staff news list', staffNewsList);
    });

    socket.on('staff add news', ({ title, content, type }) => {
        if (!currentUsername || (!isAdmin(currentUsername) && !isFounder(currentUsername))) return;
        if (!title || !content) return;
        const item = {
            id: Date.now().toString(),
            title: title.substring(0, 100),
            content: content.substring(0, 1000),
            type: ['Güncelleme', 'Duyuru', 'Kritik', 'Bilgi'].includes(type) ? type : 'Bilgi',
            by: currentUsername,
            date: new Date().toISOString()
        };
        staffNewsList.unshift(item);
        if (staffNewsList.length > 50) staffNewsList.pop();
        broadcastToStaff('staff news list', staffNewsList);
    });

    socket.on('staff delete news', ({ id }) => {
        if (!currentUsername || (!isAdmin(currentUsername) && !isFounder(currentUsername))) return;
        staffNewsList = staffNewsList.filter(n => n.id !== id);
        broadcastToStaff('staff news list', staffNewsList);
    });

    socket.on('staff pin news', ({ id }) => {
        if (!currentUsername || (!isAdmin(currentUsername) && !isFounder(currentUsername))) return;
        const item = staffNewsList.find(n => n.id === id);
        if (item) {
            item.pinned = !item.pinned;
            broadcastToStaff('staff news list', staffNewsList);
        }
    });

    socket.on('staff get todos', () => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        socket.emit('staff todos list', staffTodoList);
    });

    socket.on('staff add todo', ({ title, desc, priority, assignedTo, dueDate }) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        if (!title) return;
        const item = {
            id: Date.now().toString(),
            title: title.substring(0, 100),
            desc: (desc || '').substring(0, 300),
            priority: ['Düşük', 'Orta', 'Yüksek', 'Kritik'].includes(priority) ? priority : 'Orta',
            assignedTo: assignedTo || '',
            status: 'Bekliyor',
            by: currentUsername,
            dueDate: dueDate || '',
            date: new Date().toISOString()
        };
        staffTodoList.unshift(item);
        broadcastToStaff('staff todos list', staffTodoList);
    });

    socket.on('staff update todo', ({ id, status }) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        const todo = staffTodoList.find(t => t.id === id);
        if (todo) {
            todo.status = ['Bekliyor', 'Devam Ediyor', 'Tamamlandı'].includes(status) ? status : todo.status;
            broadcastToStaff('staff todos list', staffTodoList);
        }
    });

    socket.on('staff delete todo', ({ id }) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        staffTodoList = staffTodoList.filter(t => t.id !== id);
        broadcastToStaff('staff todos list', staffTodoList);
    });

    socket.on('staff delete message', ({ id, channel = 'genel' } = {}) => {
        if (!currentUsername || (!isAdmin(currentUsername) && !isFounder(currentUsername))) return;
        const ch = staffChannels[channel] || staffChannels.genel;
        const idx = ch.messages.findIndex(m => m.id === id);
        if (idx !== -1) {
            ch.messages.splice(idx, 1);
            broadcastToStaff('staff chat message deleted', { id, channel });
        }
    });

    socket.on('staff react message', ({ msgId, channel = 'genel', emoji } = {}) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        const allowed = ['👍','❤️','😂','😮','😢','🔥','👏','🎉'];
        if (!allowed.includes(emoji)) return;
        const ch = staffChannels[channel] || staffChannels.genel;
        const msg = ch.messages.find(m => m.id === msgId);
        if (!msg) return;
        if (!msg.reactions) msg.reactions = {};
        if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
        const idx = msg.reactions[emoji].indexOf(currentUsername);
        if (idx === -1) msg.reactions[emoji].push(currentUsername);
        else { msg.reactions[emoji].splice(idx, 1); if (!msg.reactions[emoji].length) delete msg.reactions[emoji]; }
        broadcastToStaff('staff message reaction', { msgId, channel, reactions: msg.reactions });
    });

    socket.on('staff search messages', ({ query } = {}) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        if (!query || query.length < 2) return;
        const q = query.toLowerCase();
        const results = [];
        Object.entries(staffChannels).forEach(([channel, ch]) => {
            ch.messages.forEach(msg => {
                if (msg.text && msg.text.toLowerCase().includes(q)) results.push({ ...msg, channel });
            });
        });
        results.sort((a, b) => new Date(b.date) - new Date(a.date));
        socket.emit('staff search results', results.slice(0, 30));
    });

    // ── Anketler ───────────────────────────────────────────
    socket.on('staff get polls', () => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        socket.emit('staff polls list', staffPolls);
    });

    socket.on('staff add poll', ({ question, options } = {}) => {
        if (!currentUsername || (!isAdmin(currentUsername) && !isFounder(currentUsername))) return;
        if (!question || !options || options.length < 2) return;
        const poll = {
            id: Date.now().toString(),
            question: question.substring(0, 200),
            options: options.slice(0, 6).map(o => ({ text: o.substring(0, 100), votes: [] })),
            by: currentUsername,
            date: new Date().toISOString(),
            closed: false
        };
        staffPolls.unshift(poll);
        if (staffPolls.length > 20) staffPolls.pop();
        broadcastToStaff('staff polls list', staffPolls);
    });

    socket.on('staff vote poll', ({ id, optionIndex } = {}) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        const poll = staffPolls.find(p => p.id === id);
        if (!poll || poll.closed) return;
        poll.options.forEach(o => { const i = o.votes.indexOf(currentUsername); if (i !== -1) o.votes.splice(i, 1); });
        if (poll.options[optionIndex]) poll.options[optionIndex].votes.push(currentUsername);
        broadcastToStaff('staff polls list', staffPolls);
    });

    socket.on('staff close poll', ({ id } = {}) => {
        if (!currentUsername || (!isAdmin(currentUsername) && !isFounder(currentUsername))) return;
        const poll = staffPolls.find(p => p.id === id);
        if (poll) { poll.closed = true; broadcastToStaff('staff polls list', staffPolls); }
    });

    socket.on('staff delete poll', ({ id } = {}) => {
        if (!currentUsername || (!isAdmin(currentUsername) && !isFounder(currentUsername))) return;
        staffPolls = staffPolls.filter(p => p.id !== id);
        broadcastToStaff('staff polls list', staffPolls);
    });

    // ── Todo Yorumları ─────────────────────────────────────
    socket.on('staff add todo comment', ({ todoId, text } = {}) => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        if (!text?.trim()) return;
        const todo = staffTodoList.find(t => t.id === todoId);
        if (!todo) return;
        if (!todo.comments) todo.comments = [];
        todo.comments.push({
            id: Date.now().toString(),
            text: text.trim().substring(0, 500),
            by: currentUsername,
            avatar: userProfiles[currentUsername]?.avatar || '',
            date: new Date().toISOString()
        });
        broadcastToStaff('staff todos list', staffTodoList);
    });

    // ── Ekip İstatistikleri ────────────────────────────────
    socket.on('staff get stats', () => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        const userStats = {};
        Object.values(staffChannels).forEach(ch => {
            ch.messages.forEach(msg => {
                if (!userStats[msg.username]) userStats[msg.username] = { messages: 0, todosCreated: 0, todosDone: 0 };
                userStats[msg.username].messages++;
            });
        });
        staffTodoList.forEach(t => {
            if (!userStats[t.by]) userStats[t.by] = { messages: 0, todosCreated: 0, todosDone: 0 };
            userStats[t.by].todosCreated++;
            if (t.status === 'Tamamlandı') userStats[t.by].todosDone++;
        });
        const totalMessages = Object.values(staffChannels).reduce((s, ch) => s + ch.messages.length, 0);
        socket.emit('staff stats', {
            userStats,
            totalMessages,
            channels: Object.fromEntries(Object.entries(staffChannels).map(([k, v]) => [k, v.messages.length])),
            totalTodos: staffTodoList.length,
            totalDone: staffTodoList.filter(t => t.status === 'Tamamlandı').length,
            totalPolls: staffPolls.length,
            totalNews: staffNewsList.length
        });
    });

    socket.on('staff get online members', () => {
        if (!currentUsername || (!isModerator(currentUsername) && !isFounder(currentUsername))) return;
        const members = Object.values(activeSessions)
            .filter(s => s.username && (isModerator(s.username) || isFounder(s.username)))
            .map(s => ({
                username: s.username,
                role: isFounder(s.username) ? 'founder' : (isAdmin(s.username) ? 'admin' : 'moderator'),
                avatar: userProfiles[s.username]?.avatar || ''
            }));
        socket.emit('staff online members', members);
    });

    // ── Ekip Paneli Socket Olayları Sonu ───────────────────

    socket.on('disconnect', () => {
        const username = onlineUsers[socket.id];
        if (username) {
            delete onlineUsers[socket.id];
            delete activeSessions[socket.id];
            console.log(`${username} ayrıldı.`);
            addLog('INFO', `${username} ayrıldı.`);
            notifyFounder(`${username} ayrıldı`, 'leave');
            const statusUpdate = { username, status: 'offline', lastSeen: new Date() };
            io.emit('user status', statusUpdate);
            if (userProfiles[username]) userProfiles[username].lastSeen = statusUpdate.lastSeen;
            saveProfiles();
            // Ekip paneli online listesini güncelle
            if (isModerator(username) || isFounder(username)) {
                const members = Object.values(activeSessions)
                    .filter(s => s.username && (isModerator(s.username) || isFounder(s.username)))
                    .map(s => ({
                        username: s.username,
                        role: isFounder(s.username) ? 'founder' : (isAdmin(s.username) ? 'admin' : 'moderator'),
                        avatar: userProfiles[s.username]?.avatar || ''
                    }));
                broadcastToStaff('staff online members', members);
                broadcastToStaff('staff online count', { count: members.length });
            }
        }
        // Stop log streaming if this socket was streaming
        if (logStreamingSockets.has(socket.id)) {
            logStreamingSockets.delete(socket.id);
        }
    });
});

// Zamanlanmış duyuru kontrolü (her 30 saniyede bir)
setInterval(() => {
    const scheduled = serverSettings.automations?.scheduled || [];
    const now = new Date();
    let changed = false;
    scheduled.forEach(ann => {
        if (!ann.active) return;
        const runAt = new Date(ann.runAt);
        if (isNaN(runAt.getTime())) return;
        // 30 saniyelik pencere içinde ise gönder
        if (runAt <= now && now - runAt < 30000) {
            io.emit('system broadcast', { message: ann.message, from: '🤖 Bot' });
            addBotLog(`Zamanlanmış duyuru gönderildi: "${ann.message.substring(0,50)}"`);
            addLog('INFO', `[BOT] Duyuru: "${ann.message.substring(0,50)}"`);
            if (ann.repeat === 'once') {
                ann.active = false;
            } else if (ann.repeat === 'daily') {
                const next = new Date(runAt); next.setDate(next.getDate() + 1);
                ann.runAt = next.toISOString();
            } else if (ann.repeat === 'weekly') {
                const next = new Date(runAt); next.setDate(next.getDate() + 7);
                ann.runAt = next.toISOString();
            }
            changed = true;
        }
    });
    if (changed) saveServerSettings();
}, 30000);

// 9. Sunucuyu Başlat
server.listen(PORT, '0.0.0.0', () => { // '0.0.0.0' ekleyerek tüm ağ arayüzlerinden gelen bağlantıları dinle
    console.log(`Sunucu çalışıyor: http://localhost:${PORT}`);

    // Ağdaki IP adreslerini bul ve göster
    const interfaces = os.networkInterfaces();
    const addresses = [];
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if ('IPv4' !== iface.family || iface.internal !== false) {
                continue;
            }
            addresses.push(iface.address);
        }
    }
    if (addresses.length > 0) {
        console.log('\n----------------------------------------------------');
        console.log('Ağdaki diğer cihazlardan erişim için şu adresleri deneyin:');
        addresses.forEach(addr => console.log(`   http://${addr}:${PORT}`));
        console.log('----------------------------------------------------\n');
    }

    console.log('--- İNTERNETE AÇMAK İÇİN (WiFi Dışı) ---');
    console.log('Terminalde yeni bir sekme açıp şu komutu yazarak siteni dünyaya açabilirsin:');
    console.log(`npx localtunnel --port ${PORT}`);
    console.log('----------------------------------------\n');

    console.log(`Admin paneli: http://localhost:${PORT}/admin`);
    if (!fs.existsSync(path.join(__dirname, 'index.html'))) {
        console.error("!!! UYARI !!! index.html dosyası klasörde bulunamadı. Silinmiş olabilir!");
    }
}).on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
        console.error(`HATA: ${PORT} portu zaten kullanımda! Lütfen açık olan diğer terminali kapatın.`);
    } else {
        console.error('Sunucu başlatılırken hata oluştu:', e);
    }
});