const originalSave = save;
const originalRender = render;

const NOTIFICATION_DAYS = { mating: 12, weaning: 35 };

function todayCairo() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function addDate(date, days) {
    if (!date) return '';
    const [year, month, day] = date.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + Number(days))).toISOString().slice(0, 10);
}

function fmtDate(date) {
    if (!date) return '—';
    return new Intl.DateTimeFormat('ar-EG', {
        timeZone: 'Africa/Cairo',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    }).format(new Date(`${date}T12:00:00Z`));
}

function dateDiff(date, base = todayCairo()) {
    if (!date) return 0;
    return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${base}T00:00:00Z`)) / 86400000);
}

function ensureDB() {
    const arrayKeys = ['animals', 'matings', 'births', 'feedPurchases', 'feedUses', 'health', 'sheds', 'cages', 'expenses', 'sales', 'weights', 'mortality', 'removals', 'notifications'];
    arrayKeys.forEach(key => {
        if (!Array.isArray(db[key])) db[key] = [];
    });
    db.settings = { ...defaults.settings, ...(db.settings || {}) };
    db.settings.rations = { ...defaults.settings.rations, ...(db.settings.rations || {}) };
    db.animals.forEach(a => { if (!a.id) a.id = uid(); });
    db.matings.forEach(m => { if (!m.id) m.id = uid(); });
    db.births.forEach(b => { if (!b.id) b.id = uid(); });
    db.notifications.forEach(n => { if (!n.id) n.id = uid(); });
}

function deriveRecordStatus(dueDate) {
    const diff = dateDiff(dueDate);
    if (diff < 0) return 'overdue';
    if (diff === 0) return 'due';
    return 'upcoming';
}

function syncNotifications() {
    ensureDB();
    const activeBirths = db.births.filter(b => !b.deleted);
    const activeBirthIds = new Set(activeBirths.map(b => b.id));

    activeBirths.forEach(birth => {
        const mother = db.animals.find(a => a.id === birth.motherId);
        const specs = [
            { type: 'mating', days: NOTIFICATION_DAYS.mating },
            { type: 'weaning', days: NOTIFICATION_DAYS.weaning }
        ];
        specs.forEach(spec => {
            let notification = db.notifications.find(n => n.sourceBirthId === birth.id && n.type === spec.type && !n.deleted);
            if (!notification) {
                notification = { id: uid(), sourceBirthId: birth.id, type: spec.type, createdAt: todayCairo() };
                db.notifications.push(notification);
            }
            Object.assign(notification, {
                motherId: birth.motherId,
                motherCode: mother?.code || birth.motherCode || '—',
                birthDate: birth.date,
                dueDate: addDate(birth.date, spec.days),
                updatedAt: todayCairo()
            });
            if (!['completed', 'cancelled'].includes(notification.status)) {
                notification.status = deriveRecordStatus(notification.dueDate);
            }
        });
    });

    db.notifications.forEach(n => {
        if (n.sourceBirthId && !activeBirthIds.has(n.sourceBirthId) && n.status !== 'cancelled') {
            n.status = 'cancelled';
            n.cancelledAt = todayCairo();
            n.cancelReason = 'تم حذف سجل الولادة المرتبط';
        }
    });
}

function notificationStatusLabel(status) {
    return {
        upcoming: 'قادم',
        due: 'مستحق اليوم',
        overdue: 'متأخر',
        completed: 'مكتمل',
        cancelled: 'ملغي'
    }[status] || 'قادم';
}

function notificationStatusClass(status) {
    return {
        upcoming: 'blue',
        due: 'amber',
        overdue: 'red',
        completed: 'green',
        cancelled: 'muted'
    }[status] || 'blue';
}

function remainingText(notification) {
    if (notification.status === 'completed') return 'مكتمل';
    if (notification.status === 'cancelled') return 'ملغي';
    const diff = dateDiff(notification.dueDate);
    if (diff < 0) return `متأخر ${Math.abs(diff)} يوم`;
    if (diff === 0) return 'مستحق اليوم';
    return `متبقي ${diff} يوم`;
}

function notificationMessage(notification) {
    const code = notification.motherCode || '—';
    if (notification.type === 'mating') {
        if (notification.status === 'overdue') return `تأخر موعد التلقيح للأم رقم ${code}`;
        if (notification.status === 'due') return `موعد التلقيح اليوم للأم رقم ${code}`;
        return `اقترب موعد التلقيح القادم للأم رقم ${code}`;
    }
    if (notification.status === 'overdue') return `تأخر موعد فطام خلفة الأم رقم ${code}`;
    if (notification.status === 'due') return `موعد فطام خلفة الأم رقم ${code} اليوم`;
    return `اقترب موعد فطام خلفة الأم رقم ${code}`;
}

function activeMatings() {
    return db.matings.filter(m => !m.deleted);
}

function activeBirths() {
    return db.births.filter(b => !b.deleted);
}

function taskStatus(date) {
    const diff = dateDiff(date);
    if (diff < 0) return 'overdue';
    if (diff === 0) return 'due';
    return 'upcoming';
}

function tasks() {
    syncNotifications();
    const arr = [];
    activeMatings().forEach(m => {
        const mother = db.animals.find(a => a.id === m.motherId);
        if (!mother) return;
        if (!m.palpation) {
            const date = addDate(m.date, db.settings.palpationDays);
            arr.push({ date, category: 'palpation', title: `جس الأم ${mother.code}`, detail: 'موعد فحص الحمل', status: taskStatus(date) });
        }
        if ((!m.palpation || m.palpation === 'positive') && !activeBirths().some(b => b.matingId === m.id)) {
            const date = addDate(m.date, db.settings.birthDays);
            arr.push({ date, category: 'birth', title: `ولادة متوقعة للأم ${mother.code}`, detail: 'تجهيز صندوق الولادة', status: taskStatus(date) });
        }
    });
    db.notifications.filter(n => !n.deleted && !['completed', 'cancelled'].includes(n.status)).forEach(n => {
        arr.push({
            date: n.dueDate,
            category: n.type === 'mating' ? 'mating' : 'weaning',
            title: notificationMessage(n),
            detail: n.type === 'mating' ? `تاريخ الولادة: ${fmtDate(n.birthDate)}` : `عدد المواليد: ${n.offspringCount || activeBirths().find(b => b.id === n.sourceBirthId)?.alive || 0}`,
            status: n.status,
            notificationId: n.id
        });
    });
    db.health.filter(h => h.nextDate && !h.deleted).forEach(h => {
        arr.push({ date: h.nextDate, category: 'health', title: `متابعة صحية: ${h.target || 'القطيع'}`, detail: h.medicine || h.kind, status: taskStatus(h.nextDate) });
    });
    return arr.sort((a, b) => a.date.localeCompare(b.date));
}

globalThis.save = function () {
    syncNotifications();
    originalSave();
};

globalThis.render = function () {
    syncNotifications();
    originalRender();
    if (page === 'production') bindProductionControls();
};

function statusBadge(status) {
    return `<span class="badge ${notificationStatusClass(status)}">${notificationStatusLabel(status)}</span>`;
}

function taskCard(task) {
    return `<div class="task status-${task.status}"><i class="task-dot"></i><div class="task-body"><b>${esc(task.title)}</b><small>${esc(task.detail)}</small></div><span class="task-date">${fmtDate(task.date)} · ${task.status === 'overdue' ? 'متأخر' : task.status === 'due' ? 'اليوم' : 'قادم'}</span></div>`;
}

function dashboard() {
    const activeAnimals = db.animals.filter(a => a.status === 'active' && !a.deleted);
    const mothers = activeAnimals.filter(a => a.type === 'mother');
    const males = activeAnimals.filter(a => a.type === 'male');
    const births = activeBirths();
    const monthBirth = births.filter(b => b.date?.slice(0, 7) === todayCairo().slice(0, 7)).reduce((sum, b) => sum + (+b.total || 0), 0);
    const currentLitter = births.filter(b => !b.weaned).reduce((sum, b) => sum + Math.max((+b.alive || 0) - (+b.weanedCount || 0), 0), 0);
    const stock = db.feedPurchases.reduce((sum, p) => sum + (+p.kg || 0), 0) - db.feedUses.reduce((sum, u) => sum + (+u.kg || 0), 0);
    const allTasks = tasks();
    const overdue = allTasks.filter(t => t.status === 'overdue');
    const upcoming = allTasks.filter(t => ['upcoming', 'due'].includes(t.status));
    const categories = [
        ['mating', 'التلقيح'],
        ['weaning', 'الفطام'],
        ['birth', 'الولادات'],
        ['health', 'التحصينات والعلاجات'],
        ['palpation', 'الجس']
    ];

    return `<div class="hero"><div><h2>أهلاً بك في ${esc(db.settings.farmName)} 🐇</h2><p>كل تفاصيل القطيع والإنتاج في مكان واحد.</p></div><div class="hero-art">🐇🌿</div></div>
    <div class="grid stats">${stat('إجمالي الأرانب', activeAnimals.length, '🐇')}${stat('الأمهات', mothers.length, '♀')}${stat('الذكور', males.length, '♂')}${stat('مواليد الشهر', monthBirth, '🐣')}</div>
    <div class="grid stats summary-secondary">${stat('الخلفة الحالية', currentLitter, '🌱')}${stat('مواعيد التلقيح القادمة', allTasks.filter(t => t.category === 'mating' && t.status !== 'overdue').length, '♡')}${stat('مواعيد الفطام القادمة', allTasks.filter(t => t.category === 'weaning' && t.status !== 'overdue').length, '🍼')}${stat('التنبيهات المتأخرة', overdue.length, '⚠')}</div>
    <div class="card"><div class="section-head"><div><h2>المهام والمواعيد القادمة</h2><p>تنظيم واضح حسب نوع المهمة والحالة</p></div><button class="btn secondary small" onclick="go('production')">عرض الإنتاج</button></div>
    <div class="task-category-grid">${categories.map(([key, label]) => {
        const rows = allTasks.filter(t => t.category === key).slice(0, 4);
        return `<section class="task-category"><h3>${label}</h3>${rows.length ? rows.map(taskCard).join('') : '<div class="empty compact">لا توجد مهام</div>'}</section>`;
    }).join('')}</div></div>
    <div class="grid two"><div class="card"><div class="section-head"><div><h2>المستحق اليوم والمتأخر</h2><p>الأولوية للمتابعة الفورية</p></div></div><div class="tasks">${overdue.concat(upcoming.filter(t => t.status === 'due')).length ? overdue.concat(upcoming.filter(t => t.status === 'due')).slice(0, 8).map(taskCard).join('') : '<div class="empty">لا توجد مهام مستحقة حاليًا 🌤️</div>'}</div></div>
    <div class="card"><div class="section-head"><div><h2>حالة العلف</h2><p>المخزون المتاح</p></div><button class="btn secondary small" onclick="go('feed')">إدارة العلف</button></div><div class="grid" style="grid-template-columns:1fr 1fr;margin-top:15px">${stat('المخزون', Math.max(stock, 0).toFixed(1) + ' كجم', '🌾')}${stat('استهلاك اليوم', db.settings.feedDailyKg + ' كجم', '📉')}</div><p class="note">${stock <= db.settings.feedAlertKg ? '<span class="badge red">تنبيه: المخزون وصل لحد التنبيه</span>' : '<span class="badge green">المخزون جيد</span>'}</p></div></div>
    <div class="card"><div class="section-head"><div><h2>إجراءات سريعة</h2><p>تسجيل العمليات اليومية</p></div></div><div class="grid quick" style="margin-top:12px"><button onclick="animalForm()"><span>🐇</span>إضافة أرنب</button><button onclick="matingForm()"><span>♡</span>تسجيل تلقيح</button><button onclick="birthForm()"><span>🐣</span>تسجيل ولادة</button><button onclick="feedPurchaseForm()"><span>🌾</span>شراء علف</button><button onclick="feedUseForm()"><span>📉</span>استهلاك علف</button><button onclick="healthForm()"><span>✚</span>علاج / تحصين</button></div></div>`;
}

function operationNumber(mating) {
    return `M-${String(mating.operationNo || mating.id || '').slice(-6).toUpperCase()}`;
}

function matingStatus(mating) {
    if (mating.status === 'تمت') return 'completed';
    if (mating.status === 'ولدت') return 'born';
    if (mating.palpation === 'positive') return 'positive';
    if (mating.palpation === 'negative') return 'negative';
    return 'follow';
}

function matingStatusLabel(mating) {
    return { completed: 'مكتمل', born: 'ولد', positive: 'إيجابي', negative: 'سلبي', follow: 'قيد المتابعة' }[matingStatus(mating)];
}

function matingTable(rows) {
    if (!rows.length) return '<tr><td colspan="8"><div class="empty">لا توجد تلقيحات مطابقة</div></td></tr>';
    return rows.map(m => {
        const mother = db.animals.find(a => a.id === m.motherId);
        const male = db.animals.find(a => a.id === m.maleId);
        return `<tr><td data-label="رقم العملية"><b>${esc(operationNumber(m))}</b></td><td data-label="الأم">${esc(mother?.code || '—')}</td><td data-label="الذكر">${esc(male?.code || '—')}</td><td data-label="التاريخ">${fmtDate(m.date)}</td><td data-label="الجس">${fmtDate(m.palpationDate)}</td><td data-label="النتيجة">${m.palpation === 'positive' ? 'إيجابي' : m.palpation === 'negative' ? 'سلبي' : 'لم يتم'}</td><td data-label="الحالة">${statusBadge(['completed', 'born'].includes(matingStatus(m)) ? 'completed' : matingStatus(m) === 'positive' ? 'due' : 'upcoming')}</td><td data-label="الإجراءات" class="actions"><button class="btn secondary small" onclick="matingDetails('${m.id}')">عرض</button><button class="btn secondary small" onclick="matingForm('${m.id}')">تعديل</button><button class="btn danger small" onclick="deleteMating('${m.id}')">حذف</button></td></tr>`;
    }).join('');
}

function birthTable(rows) {
    if (!rows.length) return '<tr><td colspan="9"><div class="empty">لا توجد ولادات مطابقة</div></td></tr>';
    return rows.map(b => `<tr><td data-label="الأم">${esc(b.motherCode || db.animals.find(a => a.id === b.motherId)?.code || '—')}</td><td data-label="التاريخ">${fmtDate(b.date)}</td><td data-label="إجمالي">${b.total || 0}</td><td data-label="حي">${b.alive || 0}</td><td data-label="ميت">${b.dead || 0}</td><td data-label="مفطوم">${b.weanedCount || 0}</td><td data-label="الحالة">${statusBadge(b.weaned ? 'completed' : 'upcoming')}</td><td data-label="ملاحظات">${esc(b.notes || '—')}</td><td data-label="الإجراءات" class="actions"><button class="btn secondary small" onclick="birthDetails('${b.id}')">عرض</button><button class="btn secondary small" onclick="birthForm('${b.id}')">تعديل</button><button class="btn danger small" onclick="deleteBirth('${b.id}')">حذف</button></td></tr>`).join('');
}

function notificationTable(rows) {
    if (!rows.length) return '<tr><td colspan="7"><div class="empty">لا توجد تنبيهات مسجلة</div></td></tr>';
    return rows.map(n => `<tr><td data-label="النوع">${n.type === 'mating' ? 'تلقيح' : 'فطام'}</td><td data-label="الأم">${esc(n.motherCode || '—')}</td><td data-label="تاريخ الولادة">${fmtDate(n.birthDate)}</td><td data-label="الموعد">${fmtDate(n.dueDate)}</td><td data-label="المتبقي">${remainingText(n)}</td><td data-label="الحالة">${statusBadge(n.status)}</td><td data-label="الإجراءات" class="actions">${['completed', 'cancelled'].includes(n.status) ? '<span class="badge muted">لا إجراء</span>' : `<button class="btn primary small" onclick="completeNotificationForm('${n.id}')">إتمام</button><button class="btn danger small" onclick="cancelNotification('${n.id}')">إلغاء</button>`}</td></tr>`).join('');
}

function calendarGrid() {
    const month = todayCairo().slice(0, 7);
    const [year, monthNum] = month.split('-').map(Number);
    const firstOffset = (new Date(Date.UTC(year, monthNum - 1, 1)).getUTCDay() + 1) % 7;
    const days = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < firstOffset; i++) cells.push('<div class="calendar-day empty-day"></div>');
    for (let day = 1; day <= days; day++) {
        const date = `${month}-${String(day).padStart(2, '0')}`;
        const events = db.notifications.filter(n => n.dueDate === date && n.status !== 'cancelled');
        cells.push(`<div class="calendar-day ${date === todayCairo() ? 'today' : ''}"><b>${day}</b>${events.map(n => `<span class="calendar-event ${notificationStatusClass(n.status)}">${n.type === 'mating' ? 'تلقيح' : 'فطام'} · ${esc(n.motherCode)}</span>`).join('')}</div>`);
    }
    while (cells.length < 42) cells.push('<div class="calendar-day empty-day"></div>');
    const monthLabel = new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'long' }).format(new Date(Date.UTC(year, monthNum - 1, 1)));
    return `<div class="calendar-head"><b>${monthLabel}</b></div><div class="calendar-weekdays">${['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'].map(d => `<b>${d}</b>`).join('')}</div><div class="calendar-grid">${cells.join('')}</div>`;
}

function productionPage() {
    const notifications = db.notifications.filter(n => !n.deleted).slice().sort((a, b) => b.dueDate.localeCompare(a.dueDate));
    return `<div class="grid quick"><button onclick="matingForm()"><span>♡</span>تسجيل تلقيح</button><button onclick="palpationForm()"><span>✓</span>تسجيل الجس</button><button onclick="birthForm()"><span>🐣</span>تسجيل ولادة</button></div>
    <div class="card"><div class="section-head"><div><h2>مركز التنبيهات</h2><p>التلقيح والفطام حسب تاريخ الولادة الفعلي</p></div></div><div class="table-wrap"><table class="responsive-table"><thead><tr><th>النوع</th><th>الأم</th><th>تاريخ الولادة</th><th>الموعد</th><th>المتبقي</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>${notificationTable(notifications)}</tbody></table></div></div>
    <div class="card"><div class="section-head"><div><h2>تقويم المواعيد</h2><p>المواعيد المسجلة للشهر الحالي</p></div></div>${calendarGrid()}</div>
    <div class="card"><div class="section-head"><div><h2>سجل التلقيحات</h2><p>بحث وفرز وترقيم صفحات</p></div></div><div class="toolbar"><input id="matingSearch" placeholder="بحث برقم الأم أو رقم العملية"><input id="matingDate" type="date"><select id="matingStatusFilter"><option value="">كل الحالات</option><option value="follow">قيد المتابعة</option><option value="positive">إيجابي</option><option value="negative">سلبي</option><option value="born">ولد</option><option value="completed">مكتمل</option></select><select id="matingSort"><option value="date-desc">الأحدث أولًا</option><option value="date-asc">الأقدم أولًا</option><option value="operation">رقم العملية</option></select></div><div class="table-wrap"><table class="responsive-table"><thead><tr><th>رقم العملية</th><th>الأم</th><th>الذكر</th><th>التلقيح</th><th>الجس</th><th>النتيجة</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody id="matingRows"></tbody></table></div><div id="matingPagination" class="pagination"></div></div>
    <div class="card"><div class="section-head"><div><h2>سجل الولادات</h2><p>تعديل وحذف آمن وسجل إنتاج تاريخي</p></div></div><div class="toolbar"><input id="birthSearch" placeholder="بحث برقم الأم"><input id="birthDate" type="date"><select id="birthStatusFilter"><option value="">كل الحالات</option><option value="not-weaned">لم يفطم</option><option value="weaned">مفطوم</option></select><select id="birthSort"><option value="date-desc">الأحدث أولًا</option><option value="date-asc">الأقدم أولًا</option></select></div><div class="table-wrap"><table class="responsive-table"><thead><tr><th>الأم</th><th>التاريخ</th><th>إجمالي</th><th>حي</th><th>ميت</th><th>مفطوم</th><th>الحالة</th><th>ملاحظات</th><th>إجراءات</th></tr></thead><tbody id="birthRows"></tbody></table></div><div id="birthPagination" class="pagination"></div></div>`;
}

let matingPageIndex = 0;
let birthPageIndex = 0;

function filteredMatings() {
    const query = ($('#matingSearch')?.value || '').trim().toLowerCase();
    const date = $('#matingDate')?.value || '';
    const status = $('#matingStatusFilter')?.value || '';
    const sort = $('#matingSort')?.value || 'date-desc';
    const rows = activeMatings().filter(m => {
        const mother = db.animals.find(a => a.id === m.motherId);
        const male = db.animals.find(a => a.id === m.maleId);
        const haystack = `${operationNumber(m)} ${mother?.code || ''} ${male?.code || ''} ${m.notes || ''}`.toLowerCase();
        return (!query || haystack.includes(query)) && (!date || m.date === date) && (!status || matingStatus(m) === status);
    });
    return rows.sort((a, b) => sort === 'date-asc' ? a.date.localeCompare(b.date) : sort === 'operation' ? operationNumber(a).localeCompare(operationNumber(b)) : b.date.localeCompare(a.date));
}

function filteredBirths() {
    const query = ($('#birthSearch')?.value || '').trim().toLowerCase();
    const date = $('#birthDate')?.value || '';
    const status = $('#birthStatusFilter')?.value || '';
    const sort = $('#birthSort')?.value || 'date-desc';
    const rows = activeBirths().filter(b => {
        const motherCode = b.motherCode || db.animals.find(a => a.id === b.motherId)?.code || '';
        return (!query || motherCode.toLowerCase().includes(query)) && (!date || b.date === date) && (!status || (status === 'weaned' ? b.weaned : !b.weaned));
    });
    return rows.sort((a, b) => sort === 'date-asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
}

function pagination(containerId, total, current, setPage) {
    const pages = Math.ceil(total / 8);
    const container = $(containerId);
    if (!container) return;
    container.innerHTML = pages > 1 ? Array.from({ length: pages }, (_, i) => `<button class="${i === current ? 'active' : ''}" onclick="${setPage}(${i})">${i + 1}</button>`).join('') : '';
}

function renderMatingTable() {
    const rows = filteredMatings();
    matingPageIndex = Math.min(matingPageIndex, Math.max(0, Math.ceil(rows.length / 8) - 1));
    $('#matingRows').innerHTML = matingTable(rows.slice(matingPageIndex * 8, matingPageIndex * 8 + 8));
    pagination('#matingPagination', rows.length, matingPageIndex, 'setMatingPage');
}

function renderBirthTable() {
    const rows = filteredBirths();
    birthPageIndex = Math.min(birthPageIndex, Math.max(0, Math.ceil(rows.length / 8) - 1));
    $('#birthRows').innerHTML = birthTable(rows.slice(birthPageIndex * 8, birthPageIndex * 8 + 8));
    pagination('#birthPagination', rows.length, birthPageIndex, 'setBirthPage');
}

function setMatingPage(index) {
    matingPageIndex = index;
    renderMatingTable();
}

function setBirthPage(index) {
    birthPageIndex = index;
    renderBirthTable();
}

function bindProductionControls() {
    ['matingSearch', 'matingDate', 'matingStatusFilter', 'matingSort'].forEach(id => {
        const element = $(`#${id}`);
        if (element) element.oninput = element.onchange = () => { matingPageIndex = 0; renderMatingTable(); };
    });
    ['birthSearch', 'birthDate', 'birthStatusFilter', 'birthSort'].forEach(id => {
        const element = $(`#${id}`);
        if (element) element.oninput = element.onchange = () => { birthPageIndex = 0; renderBirthTable(); };
    });
    renderMatingTable();
    renderBirthTable();
}

function confirmDialog(title, message, confirmText, onConfirm) {
    $('#modal').innerHTML = `<div class="modal-bg"><div class="modal-box confirm-box"><div class="modal-head"><h2>${esc(title)}</h2><button class="close" onclick="closeModal()">×</button></div><p class="confirm-message">${esc(message)}</p><div class="modal-actions"><button id="confirmAction" class="btn danger">${esc(confirmText)}</button><button class="btn secondary" onclick="closeModal()">إلغاء</button></div></div></div>`;
    $('#confirmAction').onclick = () => { onConfirm(); closeModal(); };
}

function matingForm(id = '') {
    const old = db.matings.find(m => m.id === id) || {};
    const mothers = db.animals.filter(a => a.type === 'mother' && a.status === 'active' && !a.deleted);
    const males = db.animals.filter(a => a.type === 'male' && a.status === 'active' && !a.deleted);
    if (!mothers.length) { notify('سجل أمًا نشطة أولًا'); return; }
    modal(id ? 'تعديل عملية التلقيح' : 'تسجيل تلقيح', `<form id="form" class="form-grid"><div class="field"><label>الأم <span class="required">*</span></label><select name="motherId" required>${mothers.map(a => `<option value="${a.id}" ${old.motherId === a.id ? 'selected' : ''}>${esc(a.code)}</option>`).join('')}</select></div><div class="field"><label>الذكر</label><select name="maleId"><option value="">غير محدد</option>${males.map(a => `<option value="${a.id}" ${old.maleId === a.id ? 'selected' : ''}>${esc(a.code)}</option>`).join('')}</select></div><div class="field"><label>تاريخ التلقيح <span class="required">*</span></label><input type="date" name="date" value="${old.date || todayCairo()}" required></div><div class="field full"><label>ملاحظات</label><textarea name="notes">${esc(old.notes || '')}</textarea></div></form>`, () => {
        const f = formData();
        if (!f.motherId || !f.date) { notify('يرجى إكمال الحقول المطلوبة'); return; }
        const button = $('#saveModal');
        button.disabled = true;
        if (id) {
            Object.assign(old, f, { updatedAt: todayCairo() });
        } else {
            db.matings.push({ id: uid(), ...f, palpation: '', status: 'قيد المتابعة', createdAt: todayCairo(), operationNo: uid().slice(-6) });
        }
        save();
        closeModal();
        notify(id ? 'تم تعديل عملية التلقيح' : 'تم تسجيل التلقيح وحساب المواعيد');
    });
}

function birthForm(id = '') {
    const old = db.births.find(b => b.id === id) || {};
    const eligible = activeMatings().filter(m => m.palpation === 'positive' && (!activeBirths().some(b => b.matingId === m.id) || old.matingId === m.id));
    if (!id && !eligible.length) { notify('لا يوجد تلقيح إيجابي جاهز لتسجيل ولادة'); return; }
    modal(id ? 'تعديل سجل الولادة' : 'تسجيل ولادة', `<form id="form" class="form-grid"><div class="field full"><label>الأم / التلقيح <span class="required">*</span></label><select name="matingId" required>${eligible.map(m => `<option value="${m.id}" ${old.matingId === m.id ? 'selected' : ''}>${esc(db.animals.find(a => a.id === m.motherId)?.code || '—')} — ${fmtDate(m.date)}</option>`).join('')}</select></div><div class="field"><label>تاريخ الولادة <span class="required">*</span></label><input name="date" type="date" value="${old.date || todayCairo()}" required></div><div class="field"><label>إجمالي المولود</label><input name="total" type="number" min="0" value="${old.total || 0}"></div><div class="field"><label>الحي</label><input name="alive" type="number" min="0" value="${old.alive || 0}"></div><div class="field"><label>الميت</label><input name="dead" type="number" min="0" value="${old.dead || 0}"></div><div class="field"><label>المفطوم</label><input name="weanedCount" type="number" min="0" value="${old.weanedCount || 0}"></div><div class="field"><label>الخسائر قبل الفطام</label><input name="lossesBeforeWeaning" type="number" min="0" value="${old.lossesBeforeWeaning || 0}"></div><div class="field full"><label>ملاحظات</label><textarea name="notes">${esc(old.notes || '')}</textarea></div></form>`, () => {
        const f = formData();
        const mating = db.matings.find(m => m.id === f.matingId);
        if (!mating || !f.date) { notify('يرجى إكمال الحقول المطلوبة'); return; }
        const total = +f.total || 0;
        const alive = +f.alive || 0;
        const dead = +f.dead || 0;
        if (alive + dead > total) { notify('عدد الأحياء والميت لا يمكن أن يتجاوز إجمالي المولود'); return; }
        const button = $('#saveModal');
        button.disabled = true;
        const data = { matingId: mating.id, motherId: mating.motherId, motherCode: db.animals.find(a => a.id === mating.motherId)?.code || '—', date: f.date, total, alive, dead, weanedCount: +f.weanedCount || 0, lossesBeforeWeaning: +f.lossesBeforeWeaning || 0, notes: f.notes, updatedAt: todayCairo() };
        if (id) Object.assign(old, data);
        else db.births.push({ id: uid(), ...data, weaned: false, createdAt: todayCairo() });
        mating.status = 'ولدت';
        save();
        closeModal();
        notify(id ? 'تم تعديل الولادة وإعادة حساب التنبيهات' : 'تم تسجيل الولادة وإنشاء تنبيهات التلقيح والفطام');
    });
}

function matingDetails(id) {
    const m = db.matings.find(x => x.id === id);
    if (!m) return;
    const mother = db.animals.find(a => a.id === m.motherId);
    const male = db.animals.find(a => a.id === m.maleId);
    const birth = activeBirths().find(b => b.matingId === m.id);
    modal('تفاصيل عملية التلقيح', `<div class="detail-grid"><p><b>رقم العملية:</b> ${esc(operationNumber(m))}</p><p><b>الأم:</b> ${esc(mother?.code || '—')}</p><p><b>الذكر:</b> ${esc(male?.code || '—')}</p><p><b>التاريخ:</b> ${fmtDate(m.date)}</p><p><b>النتيجة:</b> ${m.palpation === 'positive' ? 'إيجابي' : m.palpation === 'negative' ? 'سلبي' : 'لم يتم'}</p><p><b>الولادة المرتبطة:</b> ${birth ? fmtDate(birth.date) : 'لا توجد'}</p><p class="full"><b>ملاحظات:</b> ${esc(m.notes || '—')}</p></div>`, closeModal);
    $('#saveModal').textContent = 'إغلاق';
}

function birthDetails(id) {
    const b = db.births.find(x => x.id === id);
    if (!b) return;
    const mating = db.matings.find(m => m.id === b.matingId);
    modal('تفاصيل سجل الولادة', `<div class="detail-grid"><p><b>الأم:</b> ${esc(b.motherCode || '—')}</p><p><b>التاريخ:</b> ${fmtDate(b.date)}</p><p><b>إجمالي المولود:</b> ${b.total || 0}</p><p><b>حي:</b> ${b.alive || 0}</p><p><b>ميت:</b> ${b.dead || 0}</p><p><b>مفطوم:</b> ${b.weanedCount || 0}</p><p><b>الخسائر قبل الفطام:</b> ${b.lossesBeforeWeaning || 0}</p><p><b>التلقيح:</b> ${mating ? operationNumber(mating) : '—'}</p><p class="full"><b>ملاحظات:</b> ${esc(b.notes || '—')}</p></div>`, closeModal);
    $('#saveModal').textContent = 'إغلاق';
}

function deleteMating(id) {
    const mating = db.matings.find(m => m.id === id);
    if (!mating) return;
    const births = activeBirths().filter(b => b.matingId === id);
    const consequence = births.length ? `هذه العملية مرتبطة بـ ${births.length} سجل ولادة. عند التأكيد، سيتم إخفاء عملية التلقيح وسجلات الولادة المرتبطة، مع الاحتفاظ بها في نسخة البيانات كسجلات محذوفة.` : 'سيتم إخفاء عملية التلقيح وتحديث إحصاءات الأم والذكر.';
    confirmDialog('حذف عملية التلقيح', `هل أنت متأكد من حذف عملية التلقيح هذه؟ ${consequence}`, 'تأكيد الحذف', () => {
        mating.deleted = true;
        mating.deletedAt = todayCairo();
        mating.status = 'ملغاة';
        births.forEach(b => {
            b.deleted = true;
            b.deletedAt = todayCairo();
        });
        db.notifications.forEach(n => {
            if (births.some(b => b.id === n.sourceBirthId)) {
                n.status = 'cancelled';
                n.cancelledAt = todayCairo();
                n.cancelReason = 'تم حذف عملية التلقيح المرتبطة';
            }
        });
        save();
        notify('تم حذف عملية التلقيح وتحديث البيانات المرتبطة');
    });
}

function deleteBirth(id) {
    const birth = db.births.find(b => b.id === id);
    if (!birth) return;
    confirmDialog('حذف سجل الإنتاج', 'هل أنت متأكد من حذف سجل الإنتاج؟ لا يمكن التراجع عن هذا الإجراء. سيتم إخفاء السجل وإلغاء التنبيهات المرتبطة مع الاحتفاظ بسجل تاريخي داخلي.', 'تأكيد الحذف', () => {
        birth.deleted = true;
        birth.deletedAt = todayCairo();
        db.notifications.forEach(n => {
            if (n.sourceBirthId === id) {
                n.status = 'cancelled';
                n.cancelledAt = todayCairo();
                n.cancelReason = 'تم حذف سجل الولادة';
            }
        });
        const mating = db.matings.find(m => m.id === birth.matingId);
        if (mating && !activeBirths().some(b => b.matingId === mating.id)) mating.status = 'قيد المتابعة';
        save();
        notify('تم حذف سجل الإنتاج وإعادة حساب الإحصاءات');
    });
}

function completeNotificationForm(id) {
    const n = db.notifications.find(x => x.id === id);
    if (!n) return;
    if (n.type === 'mating') {
        const males = db.animals.filter(a => a.type === 'male' && a.status === 'active' && !a.deleted);
        modal('إتمام مهمة التلقيح', `<form id="form" class="form-grid"><div class="field"><label>تاريخ التلقيح الفعلي <span class="required">*</span></label><input name="actualDate" type="date" value="${todayCairo()}" required></div><div class="field"><label>الذكر المختار <span class="required">*</span></label><select name="maleId" required>${males.map(a => `<option value="${a.id}">${esc(a.code)}</option>`).join('')}</select></div></form>`, () => {
            const f = formData();
            if (!f.actualDate || !f.maleId) { notify('يرجى إدخال التاريخ والذكر'); return; }
            let mating = db.matings.find(m => m.sourceNotificationId === n.id);
            if (mating) Object.assign(mating, { date: f.actualDate, maleId: f.maleId, status: 'تمت', updatedAt: todayCairo() });
            else db.matings.push({ id: uid(), motherId: n.motherId, maleId: f.maleId, date: f.actualDate, sourceNotificationId: n.id, palpation: '', status: 'تمت', notes: 'تم تسجيله من إتمام تنبيه التلقيح', createdAt: todayCairo(), operationNo: uid().slice(-6) });
            Object.assign(n, { status: 'completed', completedAt: todayCairo(), actualDate: f.actualDate, maleId: f.maleId });
            save();
            closeModal();
            notify('تم إتمام التلقيح وتسجيل العملية');
        });
    } else {
        modal('تأكيد الفطام', `<form id="form" class="form-grid"><div class="field"><label>تاريخ الفطام الفعلي <span class="required">*</span></label><input name="actualDate" type="date" value="${todayCairo()}" required></div><div class="field"><label>عدد المفطومين</label><input name="weanedCount" type="number" min="0" value="0"></div><div class="field"><label>الخسائر قبل الفطام</label><input name="losses" type="number" min="0" value="0"></div><div class="field full"><label>ملاحظات</label><textarea name="notes"></textarea></div></form>`, () => {
            const f = formData();
            if (!f.actualDate) { notify('يرجى إدخال تاريخ الفطام'); return; }
            const birth = db.births.find(b => b.id === n.sourceBirthId);
            if (birth) Object.assign(birth, { weaned: true, weanedAt: f.actualDate, weanedCount: +f.weanedCount || 0, lossesBeforeWeaning: +f.losses || 0, notes: f.notes || birth.notes, updatedAt: todayCairo() });
            Object.assign(n, { status: 'completed', completedAt: todayCairo(), actualDate: f.actualDate, weanedCount: +f.weanedCount || 0, losses: +f.losses || 0, notes: f.notes });
            save();
            closeModal();
            notify('تم تأكيد الفطام وتحديث سجل الولادة');
        });
    }
}

function cancelNotification(id) {
    const n = db.notifications.find(x => x.id === id);
    if (!n) return;
    confirmDialog('إلغاء التنبيه', `هل تريد إلغاء تنبيه ${n.type === 'mating' ? 'التلقيح' : 'الفطام'} للأم ${n.motherCode || '—'}؟`, 'إلغاء التنبيه', () => {
        n.status = 'cancelled';
        n.cancelledAt = todayCairo();
        save();
        notify('تم إلغاء التنبيه');
    });
}

function animalInfo(id) {
    const a = db.animals.find(x => x.id === id);
    if (!a) return;
    const ms = activeMatings().filter(m => m.motherId === id);
    const bs = activeBirths().filter(b => b.motherId === id);
    const year = todayCairo().slice(0, 4);
    const notifications = db.notifications.filter(n => n.motherId === id && !n.deleted);
    const nextMating = notifications.find(n => n.type === 'mating' && !['completed', 'cancelled'].includes(n.status));
    const nextWeaning = notifications.find(n => n.type === 'weaning' && !['completed', 'cancelled'].includes(n.status));
    const html = `<div class="grid stats">${stat('التلقيحات', ms.length, '♡')}${stat('الولادات', bs.length, '🐣')}${stat('إجمالي المولود', bs.reduce((s, b) => s + (+b.total || 0), 0), '🐇')}${stat('إنتاج السنة الحالية', bs.filter(b => b.date?.startsWith(year)).reduce((s, b) => s + (+b.total || 0), 0), '📅')}</div><div class="card"><p><b>النوع:</b> ${a.type === 'mother' ? 'أم' : a.type === 'male' ? 'ذكر' : 'فرد'} | <b>السلالة:</b> ${esc(a.breed || '—')}</p><p><b>تاريخ الميلاد:</b> ${fmtDate(a.birthDate)} | <b>القفص/العين:</b> ${esc(a.cage || '—')} ${esc(a.cageEye || '')}</p><p><b>الحالة:</b> ${esc(a.status || 'نشط')} | <b>ملاحظات:</b> ${esc(a.notes || '—')}</p><p><b>التلقيح القادم:</b> ${nextMating ? `${fmtDate(nextMating.dueDate)} · ${remainingText(nextMating)}` : 'لا يوجد'}</p><p><b>الفطام القادم:</b> ${nextWeaning ? `${fmtDate(nextWeaning.dueDate)} · ${remainingText(nextWeaning)}` : 'لا يوجد'}</p></div><h3>سجل البطون</h3><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>إجمالي</th><th>حي</th><th>ميت</th><th>مفطوم</th></tr></thead><tbody>${bs.length ? bs.map(b => `<tr><td>${fmtDate(b.date)}</td><td>${b.total || 0}</td><td>${b.alive || 0}</td><td>${b.dead || 0}</td><td>${b.weanedCount || 0}</td></tr>`).join('') : '<tr><td colspan="5">لا توجد بطون مسجلة</td></tr>'}</tbody></table></div>`;
    modal('ملف ' + a.code, html, closeModal);
    $('#saveModal').textContent = 'إغلاق';
}

function delAnimal(id) {
    const animal = db.animals.find(a => a.id === id);
    if (!animal) return;
    confirmDialog('حذف سجل الأرنب', 'هل تريد حذف سجل الأرنب؟ سيتم الاحتفاظ بسجلات الإنتاج القديمة كبيانات تاريخية، وقد يظهر كود غير مرتبط.', 'تأكيد الحذف', () => {
        animal.deleted = true;
        animal.deletedAt = todayCairo();
        save();
        notify('تم حذف سجل الأرنب');
    });
}

function wipe() {
    confirmDialog('مسح جميع البيانات', 'سيتم حذف كل بيانات الموقع. هل أنت متأكد؟ لا يمكن التراجع عن هذا الإجراء.', 'مسح البيانات', () => {
        localStorage.removeItem(KEY);
        db = structuredClone(defaults);
        ensureDB();
        syncNotifications();
        localStorage.setItem(KEY, JSON.stringify(db));
        go('dashboard');
        notify('تم مسح البيانات');
    });
}

ensureDB();
syncNotifications();
localStorage.setItem(KEY, JSON.stringify(db));
go('dashboard');
