/* ============================================
   نور الإسلام - Islamic Website Application
   صدقة جارية - تطوير وليد جمعة
   ============================================ */

(function() {
    'use strict';

    // === State ===
    let tasbeehCount = 0;
    let totalTasbeeh = 0;
    let currentTarget = 33;
    let currentDhikr = 'سبحان الله';
    let hadithPage = 0;
    const hadithsPerPage = 5;
    let currentAzkarCategory = 'morning';
    let azkarCounters = {};

    // === DOM Ready ===
    document.addEventListener('DOMContentLoaded', init);

    function init() {
        initNavigation();
        initQuran();
        initAzkar();
        initHadith();
        initTasbeeh();
        initNames();
        initDuas();
        initShare();
        initBackToTop();
        initScrollAnimations();
        initSmoothScroll();
    }

    // === Navigation ===
    function initNavigation() {
        const nav = document.getElementById('mainNav');
        const toggle = document.getElementById('navToggle');
        const links = document.getElementById('navLinks');
        const navItems = document.querySelectorAll('.nav-link');

        toggle.addEventListener('click', () => {
            links.classList.toggle('active');
            toggle.classList.toggle('active');
        });

        navItems.forEach(link => {
            link.addEventListener('click', () => {
                links.classList.remove('active');
                toggle.classList.remove('active');
            });
        });

        window.addEventListener('scroll', () => {
            nav.classList.toggle('scrolled', window.scrollY > 50);
            updateActiveNavLink();
        });
    }

    function updateActiveNavLink() {
        const sections = document.querySelectorAll('.section');
        const navLinks = document.querySelectorAll('.nav-link');
        let current = '';

        sections.forEach(section => {
            const sectionTop = section.offsetTop - 100;
            if (window.scrollY >= sectionTop) {
                current = section.getAttribute('id');
            }
        });

        navLinks.forEach(link => {
            link.classList.remove('active');
            if (link.getAttribute('data-section') === current) {
                link.classList.add('active');
            }
        });
    }

    // === Quran ===
    function initQuran() {
        renderSurahs(SURAHS);
        const searchInput = document.getElementById('surahSearch');
        searchInput.addEventListener('input', (e) => {
            const query = e.target.value.trim();
            if (!query) {
                renderSurahs(SURAHS);
                return;
            }
            const filtered = SURAHS.filter(s =>
                s.name.includes(query) ||
                s.englishName.toLowerCase().includes(query.toLowerCase()) ||
                s.number.toString() === query
            );
            renderSurahs(filtered);
        });

        document.getElementById('closeSurah').addEventListener('click', closeSurahModal);
        document.getElementById('surahModal').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) closeSurahModal();
        });
        document.getElementById('playAudio').addEventListener('click', playSurahAudio);
    }

    function renderSurahs(surahs) {
        const grid = document.getElementById('surahGrid');
        grid.innerHTML = surahs.map(s => `
            <div class="surah-card fade-in" onclick="openSurah(${s.number})" role="button" tabindex="0">
                <div class="surah-number">${s.number}</div>
                <div class="surah-info-card">
                    <h4>${s.name}</h4>
                    <p>${s.type} · ${s.ayahs} آية</p>
                </div>
            </div>
        `).join('');
        observeFadeElements();
    }

    window.openSurah = function(number) {
        const surah = SURAHS.find(s => s.number === number);
        if (!surah) return;

        const modal = document.getElementById('surahModal');
        document.getElementById('surahTitle').textContent = `سورة ${surah.name}`;
        document.getElementById('surahInfo').textContent = `${surah.type} · ${surah.ayahs} آية`;
        document.getElementById('surahText').innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner fa-spin"></i> جارِ التحميل...</div>';
        document.getElementById('audioPlayerContainer').style.display = 'none';
        modal.classList.add('active');
        document.body.style.overflow = 'hidden';

        fetch(`https://api.alquran.cloud/v1/surah/${number}`)
            .then(r => r.json())
            .then(data => {
                if (data.code === 200) {
                    const ayahs = data.data.ayahs;
                    let html = '';
                    if (number !== 1 && number !== 9) {
                        html += '<span class="basmala">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</span>';
                    }
                    ayahs.forEach(ayah => {
                        let text = ayah.text;
                        if (number !== 1 && ayah.numberInSurah === 1) {
                            text = text.replace(/^بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\s*/, '');
                        }
                        html += `<span class="ayah">${text}</span><span class="ayah-number"> ﴿${toArabicNumber(ayah.numberInSurah)}﴾ </span>`;
                    });
                    document.getElementById('surahText').innerHTML = html;
                }
            })
            .catch(() => {
                document.getElementById('surahText').innerHTML = '<p style="color: var(--text-muted); font-family: var(--font-main);">تعذر تحميل السورة. تأكد من اتصالك بالإنترنت.</p>';
            });
    };

    function closeSurahModal() {
        const modal = document.getElementById('surahModal');
        modal.classList.remove('active');
        document.body.style.overflow = '';
        const audio = document.getElementById('surahAudio');
        audio.pause();
        audio.src = '';
    }

    function playSurahAudio() {
        const title = document.getElementById('surahTitle').textContent;
        const surahName = title.replace('سورة ', '');
        const surah = SURAHS.find(s => s.name === surahName);
        if (!surah) return;

        const reciter = document.getElementById('reciterSelect').value;
        const container = document.getElementById('audioPlayerContainer');
        const audio = document.getElementById('surahAudio');

        container.style.display = 'block';
        audio.src = `https://cdn.islamic.network/quran/audio-surah/128/${reciter}/${surah.number}.mp3`;
        audio.play().catch(() => {});
    }

    function toArabicNumber(num) {
        const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
        return num.toString().split('').map(d => arabicDigits[parseInt(d)]).join('');
    }

    // === Azkar ===
    function initAzkar() {
        renderAzkar('morning');
        document.querySelectorAll('.azkar-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.azkar-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                const cat = tab.dataset.category;
                currentAzkarCategory = cat;
                renderAzkar(cat);
            });
        });
    }

    function renderAzkar(category) {
        const list = document.getElementById('azkarList');
        const azkarData = AZKAR[category] || [];

        list.innerHTML = azkarData.map((dhikr, idx) => {
            const key = `${category}_${idx}`;
            if (!azkarCounters[key]) azkarCounters[key] = 0;
            const remaining = dhikr.count - azkarCounters[key];
            const done = remaining <= 0;

            return `
                <div class="dhikr-card fade-in ${done ? 'done' : ''}">
                    <div class="dhikr-text">${dhikr.text}</div>
                    <div class="dhikr-meta">
                        <span class="dhikr-source">${dhikr.source}</span>
                        <div class="dhikr-count-control">
                            <span class="dhikr-count-display">${done ? 'تم' : remaining + ' / ' + dhikr.count}</span>
                            <button class="dhikr-counter-btn ${done ? 'done' : ''}" onclick="countDhikr('${key}', ${idx}, '${category}')" ${done ? 'disabled' : ''}>
                                ${done ? '<i class="fas fa-check"></i>' : '<i class="fas fa-hand-pointer"></i>'}
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
        observeFadeElements();
    }

    window.countDhikr = function(key, idx, category) {
        const dhikrData = AZKAR[category][idx];
        if (!azkarCounters[key]) azkarCounters[key] = 0;
        azkarCounters[key]++;
        if (azkarCounters[key] >= dhikrData.count) {
            showToast('تم الذكر - جزاك الله خيراً');
        }
        renderAzkar(category);
    };

    // === Hadith ===
    function initHadith() {
        renderHadiths();
        document.getElementById('loadMoreHadith').addEventListener('click', () => {
            hadithPage++;
            renderHadiths();
        });
    }

    function renderHadiths() {
        const container = document.getElementById('hadithContainer');
        const end = Math.min((hadithPage + 1) * hadithsPerPage, HADITHS.length);
        const visibleHadiths = HADITHS.slice(0, end);

        container.innerHTML = visibleHadiths.map((h, i) => `
            <div class="hadith-card fade-in">
                <button class="hadith-share" onclick="shareHadith(${i})" title="مشاركة الحديث"><i class="fas fa-share-alt"></i></button>
                <div class="hadith-text">«${h.text}»</div>
                <div class="hadith-narrator">${h.narrator}</div>
                <div class="hadith-source">${h.source}</div>
            </div>
        `).join('');

        const loadMoreBtn = document.getElementById('loadMoreHadith');
        loadMoreBtn.style.display = end >= HADITHS.length ? 'none' : 'block';
        observeFadeElements();
    }

    window.shareHadith = function(idx) {
        const h = HADITHS[idx];
        const text = `«${h.text}»\n\n${h.narrator}\n${h.source}\n\nمن موقع نور الإسلام`;
        if (navigator.share) {
            navigator.share({ title: 'حديث نبوي', text: text }).catch(() => {});
        } else {
            navigator.clipboard.writeText(text).then(() => {
                showToast('تم نسخ الحديث');
            });
        }
    };

    // === Tasbeeh ===
    function initTasbeeh() {
        const btn = document.getElementById('tasbeehBtn');
        const resetBtn = document.getElementById('resetTasbeeh');

        btn.addEventListener('click', (e) => {
            tasbeehCount++;
            totalTasbeeh++;
            updateTasbeehDisplay();
            createRipple(e, btn);

            if (tasbeehCount >= currentTarget) {
                showToast(`أحسنت! أتممت ${currentDhikr} ${currentTarget} مرة`);
                if (navigator.vibrate) navigator.vibrate(200);
            }
        });

        resetBtn.addEventListener('click', () => {
            tasbeehCount = 0;
            updateTasbeehDisplay();
        });

        document.querySelectorAll('.dhikr-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.dhikr-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                currentDhikr = btn.dataset.dhikr;
                currentTarget = parseInt(btn.dataset.target);
                tasbeehCount = 0;
                document.getElementById('currentDhikr').textContent = currentDhikr;
                document.getElementById('tasbeehTarget').textContent = `الهدف: ${currentTarget}`;
                updateTasbeehDisplay();
            });
        });

        updateTasbeehDisplay();
    }

    function updateTasbeehDisplay() {
        document.getElementById('tasbeehCount').textContent = tasbeehCount;
        document.getElementById('totalCount').textContent = totalTasbeeh;

        const circle = document.getElementById('progressCircle');
        const circumference = 2 * Math.PI * 90;
        const progress = Math.min(tasbeehCount / currentTarget, 1);
        circle.style.strokeDashoffset = circumference * (1 - progress);
    }

    function createRipple(event, button) {
        const container = button.querySelector('.ripple-container');
        const ripple = document.createElement('span');
        ripple.classList.add('ripple');
        const rect = button.getBoundingClientRect();
        const size = Math.max(rect.width, rect.height);
        ripple.style.width = ripple.style.height = size + 'px';
        ripple.style.left = (event.clientX - rect.left - size / 2) + 'px';
        ripple.style.top = (event.clientY - rect.top - size / 2) + 'px';
        container.appendChild(ripple);
        setTimeout(() => ripple.remove(), 600);
    }

    // === 99 Names ===
    function initNames() {
        const grid = document.getElementById('namesGrid');
        grid.innerHTML = NAMES_OF_ALLAH.map(n => `
            <div class="name-card fade-in">
                <div class="name-number">${n.number}</div>
                <div class="name-arabic">${n.name}</div>
                <div class="name-meaning">${n.meaning}</div>
            </div>
        `).join('');
        observeFadeElements();
    }

    // === Duas ===
    function initDuas() {
        renderDuas('all');
        document.querySelectorAll('.dua-cat-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.dua-cat-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                renderDuas(btn.dataset.cat);
            });
        });
    }

    function renderDuas(category) {
        const list = document.getElementById('duaList');
        const filtered = category === 'all' ? DUAS : DUAS.filter(d => d.category === category);

        list.innerHTML = filtered.map(d => `
            <div class="dua-card fade-in">
                <div class="dua-title"><i class="fas fa-hand-holding-heart"></i> ${d.title}</div>
                <div class="dua-text">${d.text}</div>
                <div class="dua-source">${d.source}</div>
            </div>
        `).join('');
        observeFadeElements();
    }

    // === Share ===
    function initShare() {
        const url = window.location.href;
        const text = 'موقع نور الإسلام - صدقة جارية | القرآن الكريم، الأذكار، الأحاديث النبوية';

        document.getElementById('shareWhatsapp').href = `https://wa.me/?text=${encodeURIComponent(text + '\n' + url)}`;
        document.getElementById('shareTelegram').href = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
        document.getElementById('shareTwitter').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;

        document.getElementById('shareCopy').addEventListener('click', () => {
            navigator.clipboard.writeText(url).then(() => {
                showToast('تم نسخ الرابط - شاركه واكسب الأجر');
            });
        });
    }

    // === Back to Top ===
    function initBackToTop() {
        const btn = document.getElementById('backToTop');
        window.addEventListener('scroll', () => {
            btn.classList.toggle('visible', window.scrollY > 500);
        });
        btn.addEventListener('click', () => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    // === Scroll Animations ===
    function initScrollAnimations() {
        observeFadeElements();
    }

    function observeFadeElements() {
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('visible');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.1, rootMargin: '0px 0px -30px 0px' });

        document.querySelectorAll('.fade-in:not(.visible)').forEach(el => {
            observer.observe(el);
        });
    }

    // === Smooth Scroll ===
    function initSmoothScroll() {
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', function(e) {
                e.preventDefault();
                const target = document.querySelector(this.getAttribute('href'));
                if (target) {
                    const offset = 80;
                    const pos = target.getBoundingClientRect().top + window.scrollY - offset;
                    window.scrollTo({ top: pos, behavior: 'smooth' });
                }
            });
        });
    }

    // === Toast ===
    function showToast(message) {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
    }

    // === Keyboard Support ===
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeSurahModal();
        }
    });

})();
