const originalModernRender = render;
const originalModernGo = go;
const originalModernDashboard = globalThis.dashboard;

let activeNavFilter = '';
let activeNavScroll = '';

function setNavActive() {
    document.querySelectorAll('#nav button').forEach(button => {
        let active = button.dataset.page === page;
        if (active && button.dataset.filter) active = button.dataset.filter === activeNavFilter;
        if (active && button.dataset.scroll) active = button.dataset.scroll === activeNavScroll;
        if (active && !button.dataset.filter && !button.dataset.scroll && page === 'animals' && activeNavFilter) active = false;
        if (active && !button.dataset.filter && !button.dataset.scroll && page === 'production' && activeNavScroll) active = false;
        if (active && !button.dataset.filter && !button.dataset.scroll && page === 'housing' && activeNavScroll) active = false;
        button.classList.toggle('active', active);
    });
}

function updateNotificationCount() {
    const count = db.notifications.filter(n => !n.deleted && !['completed', 'cancelled'].includes(n.status)).length;
    const badge = $('#notificationCount');
    if (badge) {
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.hidden = count === 0;
    }
}

function bindModernAnimalFilter() {
    if (page !== 'animals') return;
    const search = $('#animalSearch');
    const filter = $('#animalFilter');
    const rows = $('#animalRows');
    if (!search || !filter || !rows) return;

    if (!Array.from(filter.options).some(option => option.value === 'inactive')) {
        const option = document.createElement('option');
        option.value = 'inactive';
        option.textContent = 'النفوق والاستبعاد';
        filter.appendChild(option);
    }

    const apply = () => {
        const query = search.value.trim().toLowerCase();
        const selected = filter.value;
        const filtered = db.animals.filter(animal => {
            if (animal.deleted) return false;
            const typeMatch = !selected || selected === 'inactive'
                ? selected !== 'inactive' || animal.status !== 'active'
                : animal.type === selected;
            const text = `${animal.code || ''} ${animal.breed || ''} ${animal.name || ''}`.toLowerCase();
            return typeMatch && (!query || text.includes(query));
        });
        rows.innerHTML = animalTable(filtered);
    };

    if (activeNavFilter && Array.from(filter.options).some(option => option.value === activeNavFilter)) {
        filter.value = activeNavFilter;
    }
    search.oninput = apply;
    filter.onchange = apply;
    apply();
}

function applyResponsiveTables() {
    document.querySelectorAll('#content table, #modal table').forEach(table => {
        table.classList.add('responsive-table');
        const labels = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
        table.querySelectorAll('tbody tr').forEach(row => {
            Array.from(row.children).forEach((cell, index) => {
                if (!cell.colSpan) cell.dataset.label = labels[index] || '';
            });
        });
    });
}

function applyModernShell() {
    setNavActive();
    updateNotificationCount();
    bindModernAnimalFilter();
    applyResponsiveTables();

    const todayLabel = $('#today');
    if (todayLabel) {
        todayLabel.textContent = new Intl.DateTimeFormat('ar-EG', {
            timeZone: 'Africa/Cairo',
            weekday: 'long',
            day: 'numeric',
            month: 'long'
        }).format(new Date());
    }

    const menuButton = $('#mobileMenuButton');
    if (menuButton) {
        menuButton.onclick = openDrawer;
        menuButton.setAttribute('aria-expanded', document.body.classList.contains('drawer-open') ? 'true' : 'false');
    }
    bindGlobalSearch();
}

function openDrawer() {
    document.body.classList.add('drawer-open');
    const button = $('#mobileMenuButton');
    if (button) button.setAttribute('aria-expanded', 'true');
}

function closeDrawer() {
    document.body.classList.remove('drawer-open');
    const button = $('#mobileMenuButton');
    if (button) button.setAttribute('aria-expanded', 'false');
}

function bindGlobalSearch() {
    const input = $('#globalSearch');
    const results = $('#globalSearchResults');
    if (!input || !results) return;
    input.oninput = () => {
        const term = input.value.trim().toLowerCase();
        if (term.length < 2) {
            results.hidden = true;
            results.innerHTML = '';
            return;
        }

        const items = [];
        db.animals.filter(a => !a.deleted).forEach(a => {
            const text = `${a.code || ''} ${a.breed || ''} ${a.name || ''}`.toLowerCase();
            if (text.includes(term)) items.push({ type: 'animal', id: a.id, title: a.code || 'أرنب', detail: a.type === 'mother' ? 'أم' : a.type === 'male' ? 'ذكر' : 'صغير' });
        });
        db.matings.filter(m => !m.deleted).forEach(m => {
            const mother = db.animals.find(a => a.id === m.motherId);
            const text = `${operationNumber(m)} ${mother?.code || ''} ${m.notes || ''}`.toLowerCase();
            if (text.includes(term)) items.push({ type: 'mating', id: m.id, title: operationNumber(m), detail: `تلقيح ${mother?.code || '—'} · ${fmtDate(m.date)}` });
        });
        db.births.filter(b => !b.deleted).forEach(b => {
            const text = `${b.motherCode || ''} ${b.notes || ''}`.toLowerCase();
            if (text.includes(term)) items.push({ type: 'birth', id: b.id, title: `ولادة ${b.motherCode || '—'}`, detail: fmtDate(b.date) });
        });

        results.innerHTML = items.slice(0, 7).map(item =>
            `<button type="button" class="search-result" onclick="openSearchResult('${item.type}','${item.id}')"><b>${esc(item.title)}</b><small>${esc(item.detail)}</small></button>`
        ).join('') || '<div class="search-empty">لا توجد نتائج مطابقة</div>';
        results.hidden = false;
    };
}

function openSearchResult(type, id) {
    const results = $('#globalSearchResults');
    const input = $('#globalSearch');
    if (results) results.hidden = true;
    if (input) input.value = '';

    if (type === 'animal') {
        go('animals');
        setTimeout(() => animalInfo(id), 0);
    } else if (type === 'mating') {
        go('production');
        setTimeout(() => matingDetails(id), 0);
    } else if (type === 'birth') {
        go('production');
        setTimeout(() => birthDetails(id), 0);
    }
}

function scrollToSection(section) {
    const labels = {
        mating: 'سجل التلقيحات',
        birth: 'سجل الولادات',
        notification: 'مركز التنبيهات',
        cages: 'الأقفاص',
        sheds: 'العنابر',
        weight: 'سجل الوزن'
    };
    const label = labels[section];
    if (!label) return;
    const heading = Array.from(document.querySelectorAll('#content h2')).find(h => h.textContent.includes(label));
    heading?.closest('.card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function bindNavGroups() {
    const nav = $('#nav');
    if (!nav) return;
    nav.addEventListener('click', event => {
        const button = event.target.closest('[data-page]');
        if (!button) return;
        activeNavFilter = button.dataset.filter || '';
        activeNavScroll = button.dataset.scroll || '';
        closeDrawer();

        setTimeout(() => {
            if (button.dataset.filter && page === 'animals') {
                const filter = $('#animalFilter');
                if (filter) {
                    filter.value = button.dataset.filter;
                    if (filter.onchange) filter.onchange();
                }
            }
            if (button.dataset.scroll) scrollToSection(button.dataset.scroll);
            setNavActive();
        }, 0);
    });
}

function monthKey(offset) {
    const now = new Date(`${todayCairo()}T12:00:00Z`);
    now.setUTCMonth(now.getUTCMonth() + offset);
    return now.toISOString().slice(0, 7);
}

function dashboardActivity() {
    const activity = [];
    db.births.filter(b => !b.deleted).forEach(b => activity.push({
        date: b.date || '',
        title: `ولادة للأم ${b.motherCode || '—'}`,
        detail: `${b.total || 0} مولود، ${b.alive || 0} حي`
    }));
    db.matings.filter(m => !m.deleted).forEach(m => {
        const mother = db.animals.find(a => a.id === m.motherId);
        activity.push({ date: m.date || '', title: `تلقيح للأم ${mother?.code || '—'}`, detail: m.palpation === 'positive' ? 'نتيجة الجس إيجابية' : m.palpation === 'negative' ? 'نتيجة الجس سلبية' : 'قيد المتابعة' });
    });
    db.health.filter(h => !h.deleted).forEach(h => activity.push({
        date: h.date || '',
        title: h.kind || 'إجراء صحي',
        detail: h.target || h.medicine || 'القطيع'
    }));
    return activity.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
}

function productionChart() {
    const months = [-5, -4, -3, -2, -1, 0].map(offset => {
        const key = monthKey(offset);
        const total = db.births.filter(b => !b.deleted && b.date?.startsWith(key)).reduce((sum, b) => sum + (+b.total || 0), 0);
        const label = new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', month: 'short' }).format(new Date(`${key}-01T12:00:00Z`));
        return { key, label, total };
    });
    const maximum = Math.max(...months.map(m => m.total), 1);
    return `<div class="production-chart">${months.map(m => `<div class="chart-column"><div class="chart-track"><span style="height:${Math.max((m.total / maximum) * 100, m.total ? 8 : 2)}%"></span></div><b>${m.total}</b><small>${m.label}</small></div>`).join('')}</div>`;
}

globalThis.dashboard = function () {
    const html = originalModernDashboard();
    const youngCount = db.animals.filter(a => !a.deleted && a.type === 'rabbit' && a.status === 'active').length;
    const withYoung = html.replace('</div><div class="grid stats summary-secondary"', `${stat('عدد الصغار', youngCount, '🐇')}</div><div class="grid stats summary-secondary"`);
    const activity = dashboardActivity();
    const extras = `<div class="grid two dashboard-insights"><section class="card"><div class="section-head"><div><h2>النشاط الحديث</h2><p>آخر العمليات المسجلة في المزرعة</p></div></div><div class="activity-list">${activity.length ? activity.map(item => `<div class="activity-item"><span class="activity-dot"></span><div><b>${esc(item.title)}</b><small>${esc(item.detail)}</small></div><time>${fmtDate(item.date)}</time></div>`).join('') : '<div class="empty">لا يوجد نشاط مسجل</div>'}</div></section><section class="card"><div class="section-head"><div><h2>إنتاج الأشهر الستة الأخيرة</h2><p>إجمالي المولود حسب الشهر</p></div></div>${productionChart()}</section></div>`;
    return withYoung + extras;
};

globalThis.go = function (pageName) {
    activeNavFilter = '';
    activeNavScroll = '';
    originalModernGo(pageName);
};

globalThis.render = function () {
    originalModernRender();
    applyModernShell();
};

globalThis.mobileNav = function () {
    const mobileNavElement = $('#mobile-nav');
    if (!mobileNavElement) return;
    mobileNavElement.className = 'drawer-overlay';
    mobileNavElement.innerHTML = '<button type="button" onclick="closeDrawer()" aria-label="إغلاق القائمة"></button>';
};

globalThis.openDrawer = openDrawer;
globalThis.closeDrawer = closeDrawer;
globalThis.openSearchResult = openSearchResult;

bindNavGroups();
render();
