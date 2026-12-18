// /teacher/exam/create - Dual Date (Flatpickr calendar) + 24h Analog Clock Dial & HH:mm Input
(() => {
    const endCard = document.getElementById('endCard');
    const startDateBtn = document.getElementById('startDateBtn');
    const startTimeBtn = document.getElementById('startTimeBtn');
    const endDateBtn = document.getElementById('endDateBtn');
    const endTimeBtn = document.getElementById('endTimeBtn');
    const startDateVal = document.getElementById('startDateVal');
    const startTimeVal = document.getElementById('startTimeVal');
    const endDateVal = document.getElementById('endDateVal');
    const endTimeVal = document.getElementById('endTimeVal');
    const startDateInput = document.getElementById('startDateInput');
    const startTimeInput = document.getElementById('startTimeInput');
    const endDateInput = document.getElementById('endDateInput');
    const endTimeInput = document.getElementById('endTimeInput');
    const summary = document.getElementById('schedule-summary');
    const setStartNowBtn = document.getElementById('setStartNowBtn');

    // analog clock modal elements
    const clockModal = document.getElementById('clockModal');
    const clockModalTitle = document.getElementById('clockModalTitle');
    const clockCloseBtn = document.getElementById('clockCloseBtn');
    const clockModeHourBtn = document.getElementById('clockModeHourBtn');
    const clockModeMinBtn = document.getElementById('clockModeMinBtn');
    const clockTextInput = document.getElementById('clockTextInput');
    const clockInputErr = document.getElementById('clockInputErr');
    const clockDialSvg = document.getElementById('clockDialSvg');
    const clockNowBtn = document.getElementById('clockNowBtn');
    const clockApplyBtn = document.getElementById('clockApplyBtn');

    if (!startDateBtn || !startTimeBtn || !endDateBtn || !endTimeBtn || !summary) return;

    const pad2 = n => String(n).padStart(2, '0');
    const SVG_NS = 'http://www.w3.org/2000/svg';

    const state = {
        start: { year: null, month: null, day: null, hour: null, minute: null },
        end: { year: null, month: null, day: null, hour: null, minute: null },
    };

    const clockState = {
        slotName: 'start',
        mode: 'hour', // 'hour' | 'minute'
        hour: 0,
        minute: 0,
        dragging: false,
    };

    function formatDatePart(slot) {
        if (slot.year === null) return '選擇日期';
        return `${slot.year}-${pad2(slot.month)}-${pad2(slot.day)}`;
    }

    function formatTimePart(slot) {
        if (slot.hour === null) return '選擇時間';
        return `${pad2(slot.hour)}:${pad2(slot.minute)}`;
    }

    function formatLocalDateTimeValue(slot) {
        if (slot.year === null || slot.hour === null) return '';
        return `${slot.year}-${pad2(slot.month)}-${pad2(slot.day)}T${pad2(slot.hour)}:${pad2(slot.minute)}`;
    }

    function dispatchFieldEvents(el) {
        if (!el) return;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function slotToDate(slot) {
        if (slot.year === null || slot.hour === null) return null;
        const d = new Date(slot.year, slot.month - 1, slot.day, slot.hour, slot.minute, 0, 0);
        return Number.isFinite(d.getTime()) ? d : null;
    }

    function applyDateToSlot(slotName, dateObj) {
        const slot = state[slotName];
        if (!dateObj || !Number.isFinite(dateObj.getTime())) {
            slot.year = slot.month = slot.day = slot.hour = slot.minute = null;
            return;
        }
        slot.year = dateObj.getFullYear();
        slot.month = dateObj.getMonth() + 1;
        slot.day = dateObj.getDate();
        slot.hour = dateObj.getHours();
        slot.minute = dateObj.getMinutes();
    }

    let datePickers = { startDate: null, endDate: null };

    function syncPickersAndButtons(dispatchEvents = false) {
        startDateVal.textContent = formatDatePart(state.start);
        startTimeVal.textContent = formatTimePart(state.start);
        endDateVal.textContent = formatDatePart(state.end);
        endTimeVal.textContent = formatTimePart(state.end);

        const sDate = slotToDate(state.start);
        const eDate = slotToDate(state.end);

        if (datePickers.startDate) {
            if (sDate) datePickers.startDate.setDate(sDate, false);
            else datePickers.startDate.clear(false);
        }
        if (datePickers.endDate) {
            if (eDate) datePickers.endDate.setDate(eDate, false);
            else datePickers.endDate.clear(false);
        }

        const startDtLocal = formatLocalDateTimeValue(state.start);
        const endDtLocal = formatLocalDateTimeValue(state.end);
        if (startDateInput) {
            startDateInput.value = sDate ? formatDatePart(state.start) : '';
            startDateInput.dataset.datetimeLocal = startDtLocal;
        }
        if (startTimeInput) {
            startTimeInput.value = sDate ? formatTimePart(state.start) : '';
            startTimeInput.dataset.datetimeLocal = startDtLocal;
        }
        if (endDateInput) {
            endDateInput.value = eDate ? formatDatePart(state.end) : '';
            endDateInput.dataset.datetimeLocal = endDtLocal;
        }
        if (endTimeInput) {
            endTimeInput.value = eDate ? formatTimePart(state.end) : '';
            endTimeInput.dataset.datetimeLocal = endDtLocal;
        }

        updateSummary();

        if (dispatchEvents) {
            dispatchFieldEvents(startDateInput);
            dispatchFieldEvents(startTimeInput);
            dispatchFieldEvents(endDateInput);
            dispatchFieldEvents(endTimeInput);
        }
    }

    function updateSummary() {
        const a = slotToDate(state.start);
        const b = slotToDate(state.end);

        if (!a || !b) {
            summary.classList.remove('invalid');
            endCard?.classList.remove('is-invalid');
            summary.textContent = '請點擊上方「日期」與「時間」按鈕設定開始與結束時間。';
            return;
        }

        const minutes = Math.round((b.getTime() - a.getTime()) / 60000);
        if (minutes <= 0) {
            summary.classList.add('invalid');
            endCard?.classList.add('is-invalid');
            summary.textContent = '⚠ 結束時間必須晚於開始時間，請重新調整後再儲存或發布。';
            return;
        }

        summary.classList.remove('invalid');
        endCard?.classList.remove('is-invalid');
        const hours = Math.floor(minutes / 60);
        const remMins = minutes % 60;
        const durationLabel = hours > 0
            ? (remMins > 0 ? `${hours} 小時 ${remMins} 分鐘` : `${hours} 小時`)
            : `${remMins} 分鐘`;
        summary.textContent = `考試長度：${durationLabel}（本地時間 ${ACG.formatLocalDateTime(a)} ～ ${ACG.formatLocalDateTime(b)}）`;
    }

    function onDatePicked(slotName, selectedDates) {
        if (!selectedDates || !selectedDates.length) return;
        const picked = selectedDates[0];
        const slot = state[slotName];
        slot.year = picked.getFullYear();
        slot.month = picked.getMonth() + 1;
        slot.day = picked.getDate();
        if (slot.hour === null) {
            const now = new Date();
            slot.hour = now.getHours();
            slot.minute = now.getMinutes();
        }
        syncPickersAndButtons(true);
    }

    // ---------- Custom SVG 24-Hour Dual-Ring Analog Clock + Synchronized HH:mm Input ----------

    function svgEl(tag, attrs = {}) {
        const el = document.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) {
            el.setAttribute(k, String(v));
        }
        return el;
    }

    function renderClockDial() {
        if (!clockDialSvg) return;
        clockDialSvg.replaceChildren();

        const cx = 130;
        const cy = 130;
        const outerR = 100;
        const innerR = 66;

        // clock face background
        clockDialSvg.append(svgEl('circle', {
            cx, cy, r: 122,
            fill: '#0b1220',
            stroke: '#334155',
            'stroke-width': 2,
        }));

        // compute active hand endpoint
        let handAngleDeg = 0;
        let handRadius = outerR;
        if (clockState.mode === 'hour') {
            const isInner = clockState.hour >= 12;
            const posIndex = clockState.hour % 12;
            handAngleDeg = posIndex * 30;
            handRadius = isInner ? innerR : outerR;
        } else {
            handAngleDeg = clockState.minute * 6;
            handRadius = outerR;
        }

        const rad = (handAngleDeg - 90) * (Math.PI / 180);
        const hx = cx + handRadius * Math.cos(rad);
        const hy = cy + handRadius * Math.sin(rad);

        // hand line & selector bubble
        clockDialSvg.append(svgEl('line', {
            x1: cx, y1: cy, x2: hx, y2: hy,
            stroke: '#3b82f6',
            'stroke-width': 3,
            'stroke-linecap': 'round',
        }));
        clockDialSvg.append(svgEl('circle', {
            cx: hx, cy: hy, r: 17,
            fill: '#2563eb',
        }));
        clockDialSvg.append(svgEl('circle', {
            cx, cy, r: 5,
            fill: '#60a5fa',
        }));

        if (clockState.mode === 'hour') {
            // outer ring: 00..11, inner ring: 12..23
            for (let h = 0; h < 24; h++) {
                const isInner = h >= 12;
                const r = isInner ? innerR : outerR;
                const angle = ((h % 12) * 30 - 90) * (Math.PI / 180);
                const x = cx + r * Math.cos(angle);
                const y = cy + r * Math.sin(angle);
                const isSelected = h === clockState.hour;

                const txt = svgEl('text', {
                    x, y,
                    'text-anchor': 'middle',
                    'dominant-baseline': 'central',
                    fill: isSelected ? '#ffffff' : (isInner ? '#94a3b8' : '#e2e8f0'),
                    'font-size': isInner ? '12' : '14',
                    'font-weight': isSelected ? '700' : '600',
                });
                txt.textContent = pad2(h);
                clockDialSvg.append(txt);
            }
        } else {
            // 60-minute tick marks + 00..55 labels
            for (let m = 0; m < 60; m++) {
                const angle = (m * 6 - 90) * (Math.PI / 180);
                if (m % 5 === 0) {
                    const x = cx + outerR * Math.cos(angle);
                    const y = cy + outerR * Math.sin(angle);
                    const isSelected = m === clockState.minute;
                    const txt = svgEl('text', {
                        x, y,
                        'text-anchor': 'middle',
                        'dominant-baseline': 'central',
                        fill: isSelected ? '#ffffff' : '#e2e8f0',
                        'font-size': '13.5',
                        'font-weight': isSelected ? '700' : '600',
                    });
                    txt.textContent = pad2(m);
                    clockDialSvg.append(txt);
                } else {
                    const dotX = cx + 115 * Math.cos(angle);
                    const dotY = cy + 115 * Math.sin(angle);
                    clockDialSvg.append(svgEl('circle', {
                        cx: dotX, cy: dotY, r: m === clockState.minute ? 3 : 1.3,
                        fill: m === clockState.minute ? '#93c5fd' : '#475569',
                    }));
                }
            }
        }

        clockModeHourBtn.classList.toggle('is-active', clockState.mode === 'hour');
        clockModeMinBtn.classList.toggle('is-active', clockState.mode === 'minute');
    }

    function commitClockToSlot() {
        const slot = state[clockState.slotName];
        if (slot.year === null) {
            const now = new Date();
            slot.year = now.getFullYear();
            slot.month = now.getMonth() + 1;
            slot.day = now.getDate();
        }
        slot.hour = clockState.hour;
        slot.minute = clockState.minute;
        syncPickersAndButtons(true);
    }

    function syncClockTextFromDial() {
        clockTextInput.value = `${pad2(clockState.hour)}:${pad2(clockState.minute)}`;
        clockInputErr.textContent = '';
    }

    function handleDialPointer(evt, isRelease = false) {
        const rect = clockDialSvg.getBoundingClientRect();
        const x = ((evt.clientX - rect.left) / rect.width) * 260 - 130;
        const y = ((evt.clientY - rect.top) / rect.height) * 260 - 130;
        const dist = Math.hypot(x, y);
        let deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
        if (deg < 0) deg += 360;

        if (clockState.mode === 'hour') {
            const sector = Math.round(deg / 30) % 12;
            const isInner = dist < 83;
            clockState.hour = isInner ? sector + 12 : sector;
            syncClockTextFromDial();
            commitClockToSlot();
            if (isRelease) {
                // smoothly switch to minute selection after picking hour
                clockState.mode = 'minute';
            }
            renderClockDial();
        } else {
            clockState.minute = Math.round(deg / 6) % 60;
            syncClockTextFromDial();
            commitClockToSlot();
            renderClockDial();
        }
    }

    function openClockModal(slotName) {
        clockState.slotName = slotName;
        clockState.mode = 'hour';
        const slot = state[slotName];
        const now = new Date();
        clockState.hour = slot.hour !== null ? slot.hour : now.getHours();
        clockState.minute = slot.minute !== null ? slot.minute : now.getMinutes();

        clockModalTitle.textContent = slotName === 'start'
            ? '設定開始時間（24 小時制）'
            : '設定結束時間（24 小時制）';
        syncClockTextFromDial();
        renderClockDial();
        clockModal.classList.remove('hidden');
    }

    function closeClockModal() {
        clockState.dragging = false;
        clockModal.classList.add('hidden');
    }

    if (clockDialSvg) {
        clockDialSvg.addEventListener('pointerdown', (e) => {
            clockState.dragging = true;
            clockDialSvg.setPointerCapture?.(e.pointerId);
            handleDialPointer(e, false);
        });
        clockDialSvg.addEventListener('pointermove', (e) => {
            if (!clockState.dragging) return;
            handleDialPointer(e, false);
        });
        clockDialSvg.addEventListener('pointerup', (e) => {
            if (!clockState.dragging) return;
            clockState.dragging = false;
            handleDialPointer(e, true);
        });
    }

    clockModeHourBtn?.addEventListener('click', () => {
        clockState.mode = 'hour';
        renderClockDial();
    });
    clockModeMinBtn?.addEventListener('click', () => {
        clockState.mode = 'minute';
        renderClockDial();
    });

    // two-way sync: typing HH:mm immediately moves the analog dial & updates the slot
    clockTextInput?.addEventListener('input', () => {
        const raw = clockTextInput.value.trim();
        const m = raw.match(/^(\d{1,2}):(\d{2})$/);
        if (!m) {
            if (raw.length >= 4) clockInputErr.textContent = '請輸入有效 24 小時制時間（例如 09:30 或 14:45）';
            return;
        }
        const h = Number(m[1]);
        const min = Number(m[2]);
        if (h < 0 || h > 23 || min < 0 || min > 59) {
            clockInputErr.textContent = '小時須為 00–23、分鐘須為 00–59';
            return;
        }
        clockInputErr.textContent = '';
        clockState.hour = h;
        clockState.minute = min;
        commitClockToSlot();
        renderClockDial();
    });

    clockNowBtn?.addEventListener('click', () => {
        const now = new Date();
        clockState.hour = now.getHours();
        clockState.minute = now.getMinutes();
        syncClockTextFromDial();
        commitClockToSlot();
        renderClockDial();
    });
    clockApplyBtn?.addEventListener('click', () => {
        commitClockToSlot();
        closeClockModal();
    });
    clockCloseBtn?.addEventListener('click', closeClockModal);
    clockModal?.addEventListener('click', (e) => {
        if (e.target === clockModal) closeClockModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && clockModal && !clockModal.classList.contains('hidden')) {
            closeClockModal();
        }
    });

    // initialize Flatpickr date-only calendars for the two Date buttons
    if (typeof window.flatpickr === 'function') {
        const zhLocale = window.flatpickr?.l10ns?.zh_tw || 'default';
        datePickers.startDate = window.flatpickr(startDateInput, {
            enableTime: false,
            dateFormat: 'Y-m-d',
            locale: zhLocale,
            positionElement: startDateBtn,
            onChange: dates => onDatePicked('start', dates),
        });
        datePickers.endDate = window.flatpickr(endDateInput, {
            enableTime: false,
            dateFormat: 'Y-m-d',
            locale: zhLocale,
            positionElement: endDateBtn,
            onChange: dates => onDatePicked('end', dates),
        });
    }

    startDateBtn.addEventListener('click', () => datePickers.startDate?.open());
    endDateBtn.addEventListener('click', () => datePickers.endDate?.open());
    startTimeBtn.addEventListener('click', () => openClockModal('start'));
    endTimeBtn.addEventListener('click', () => openClockModal('end'));

    if (setStartNowBtn) {
        setStartNowBtn.addEventListener('click', () => {
            const now = new Date();
            now.setSeconds(0, 0);
            const prevStart = slotToDate(state.start);
            const prevEnd = slotToDate(state.end);
            const prevDurationMs = (prevStart && prevEnd)
                ? (prevEnd.getTime() - prevStart.getTime())
                : 0;

            applyDateToSlot('start', now);
            let nextEnd;
            if (prevDurationMs > 0) {
                nextEnd = new Date(now.getTime() + prevDurationMs);
            } else if (!prevStart && prevEnd && prevEnd.getTime() > now.getTime()) {
                nextEnd = prevEnd;
            } else {
                nextEnd = new Date(now.getTime() + 60 * 60000);
            }
            applyDateToSlot('end', nextEnd);
            syncPickersAndButtons(true);
            summary.textContent += '（已設為目前時間並同步結束時間）';
        });
    }

    document.querySelectorAll('[data-end-delta]').forEach(btn => {
        btn.addEventListener('click', () => {
            const deltaMins = Number(btn.dataset.endDelta);
            if (!Number.isFinite(deltaMins) || deltaMins === 0) return;

            let startDate = slotToDate(state.start);
            if (!startDate) {
                startDate = new Date();
                startDate.setSeconds(0, 0);
                applyDateToSlot('start', startDate);
            }

            const baseEnd = slotToDate(state.end) || startDate;
            let nextEnd = new Date(baseEnd.getTime() + deltaMins * 60000);
            let clamped = false;

            const minAllowedEndMs = startDate.getTime() + 60000;
            if (deltaMins < 0 && nextEnd.getTime() < minAllowedEndMs) {
                nextEnd = new Date(minAllowedEndMs);
                clamped = true;
            }

            applyDateToSlot('end', nextEnd);
            syncPickersAndButtons(true);

            if (clamped) {
                summary.textContent += '（已達最短限制：結束時間不可早於開始時間，已自動保留為開始時間 + 1 分鐘）';
            }
        });
    });

    // apply local default (today + now, end = +1 hour) ONLY for brand-new exams (no ?uuid=)
    const isEditingExisting = !!new URLSearchParams(location.search).get('uuid');
    if (!isEditingExisting) {
        const now = new Date();
        now.setSeconds(0, 0);
        applyDateToSlot('start', now);
        applyDateToSlot('end', new Date(now.getTime() + 60 * 60000));
        syncPickersAndButtons();
    } else {
        startDateVal.textContent = '載入中...';
        startTimeVal.textContent = '載入中...';
        endDateVal.textContent = '載入中...';
        endTimeVal.textContent = '載入中...';
        updateSummary();
    }

    window.ExamSchedule = {
        setRange(startIso, endIso) {
            const s = ACG.parseUtcDate(startIso);
            const e = ACG.parseUtcDate(endIso);
            applyDateToSlot('start', s);
            applyDateToSlot('end', e);
            syncPickersAndButtons();
        },
        getIsoRange() {
            const startDate = slotToDate(state.start);
            const endDate = slotToDate(state.end);
            return {
                startDate,
                endDate,
                startIso: startDate ? startDate.toISOString() : '',
                endIso: endDate ? endDate.toISOString() : '',
                isOrderValid: !(startDate && endDate && endDate.getTime() <= startDate.getTime()),
            };
        },
        focusInvalid() {
            endCard?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
        update: updateSummary,
    };
})();
