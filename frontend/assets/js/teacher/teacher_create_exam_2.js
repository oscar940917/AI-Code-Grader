// /teacher/exam/create - Dual independent Date + 24h Time button pickers with local defaults & UTC ISO export
(() => {
    const startCard = document.getElementById('startCard');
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

    if (!startDateBtn || !startTimeBtn || !endDateBtn || !endTimeBtn || !summary) return;

    const pad2 = n => String(n).padStart(2, '0');

    // store local parts independently so date & time buttons stay perfectly in sync
    const state = {
        start: { year: null, month: null, day: null, hour: null, minute: null },
        end: { year: null, month: null, day: null, hour: null, minute: null },
    };

    function formatDatePart(slot) {
        if (slot.year === null) return '選擇日期';
        return `${slot.year}-${pad2(slot.month)}-${pad2(slot.day)}`;
    }

    function formatTimePart(slot) {
        if (slot.hour === null) return '選擇時間';
        return `${pad2(slot.hour)}:${pad2(slot.minute)}`;
    }

    // merge a slot's local date + time into a JS Date object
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

    let pickers = {
        startDate: null,
        startTime: null,
        endDate: null,
        endTime: null,
    };

    function syncPickersAndButtons() {
        startDateVal.textContent = formatDatePart(state.start);
        startTimeVal.textContent = formatTimePart(state.start);
        endDateVal.textContent = formatDatePart(state.end);
        endTimeVal.textContent = formatTimePart(state.end);

        const sDate = slotToDate(state.start);
        const eDate = slotToDate(state.end);

        if (pickers.startDate) {
            if (sDate) pickers.startDate.setDate(sDate, false);
            else pickers.startDate.clear(false);
        }
        if (pickers.startTime) {
            if (sDate) pickers.startTime.setDate(sDate, false);
            else pickers.startTime.clear(false);
        }
        if (pickers.endDate) {
            if (eDate) pickers.endDate.setDate(eDate, false);
            else pickers.endDate.clear(false);
        }
        if (pickers.endTime) {
            if (eDate) pickers.endTime.setDate(eDate, false);
            else pickers.endTime.clear(false);
        }

        updateSummary();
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
        const localStart = ACG.formatLocalDateTime(a);
        const localEnd = ACG.formatLocalDateTime(b);
        summary.textContent = `考試長度：${durationLabel}（本地時間 ${localStart} ～ ${localEnd}）`;
    }

    function onDatePicked(slotName, selectedDates) {
        if (!selectedDates || !selectedDates.length) return;
        const picked = selectedDates[0];
        const slot = state[slotName];
        slot.year = picked.getFullYear();
        slot.month = picked.getMonth() + 1;
        slot.day = picked.getDate();
        // if time wasn't chosen yet, default it to current local hour/minute
        if (slot.hour === null) {
            const now = new Date();
            slot.hour = now.getHours();
            slot.minute = now.getMinutes();
        }
        syncPickersAndButtons();
    }

    function onTimePicked(slotName, selectedDates) {
        if (!selectedDates || !selectedDates.length) return;
        const picked = selectedDates[0];
        const slot = state[slotName];
        // if date wasn't chosen yet, default it to local today
        if (slot.year === null) {
            const now = new Date();
            slot.year = now.getFullYear();
            slot.month = now.getMonth() + 1;
            slot.day = now.getDate();
        }
        slot.hour = picked.getHours();
        slot.minute = picked.getMinutes();
        syncPickersAndButtons();
    }

    // initialize four independent Flatpickr popovers (2 date-only calendars + 2 24h time pickers)
    if (typeof window.flatpickr === 'function') {
        const zhLocale = window.flatpickr?.l10ns?.zh_tw || 'default';

        pickers.startDate = window.flatpickr(startDateInput, {
            enableTime: false,
            dateFormat: 'Y-m-d',
            locale: zhLocale,
            positionElement: startDateBtn,
            onChange: dates => onDatePicked('start', dates),
        });
        pickers.startTime = window.flatpickr(startTimeInput, {
            enableTime: true,
            noCalendar: true,
            time_24hr: true,
            dateFormat: 'H:i',
            minuteIncrement: 1,
            positionElement: startTimeBtn,
            onChange: dates => onTimePicked('start', dates),
        });
        pickers.endDate = window.flatpickr(endDateInput, {
            enableTime: false,
            dateFormat: 'Y-m-d',
            locale: zhLocale,
            positionElement: endDateBtn,
            onChange: dates => onDatePicked('end', dates),
        });
        pickers.endTime = window.flatpickr(endTimeInput, {
            enableTime: true,
            noCalendar: true,
            time_24hr: true,
            dateFormat: 'H:i',
            minuteIncrement: 1,
            positionElement: endTimeBtn,
            onChange: dates => onTimePicked('end', dates),
        });
    }

    startDateBtn.addEventListener('click', () => pickers.startDate?.open());
    startTimeBtn.addEventListener('click', () => pickers.startTime?.open());
    endDateBtn.addEventListener('click', () => pickers.endDate?.open());
    endTimeBtn.addEventListener('click', () => pickers.endTime?.open());

    if (setStartNowBtn) {
        setStartNowBtn.addEventListener('click', () => {
            const now = new Date();
            now.setSeconds(0, 0);
            applyDateToSlot('start', now);
            // keep duration sane if end isn't set yet
            if (!slotToDate(state.end)) {
                applyDateToSlot('end', new Date(now.getTime() + 60 * 60000));
            }
            syncPickersAndButtons();
        });
    }

    // quick duration buttons: extend end time from start time (+30m / +1h / +1.5h / +2h)
    document.querySelectorAll('[data-minutes]').forEach(btn => {
        btn.addEventListener('click', () => {
            let startDate = slotToDate(state.start);
            if (!startDate) {
                startDate = new Date();
                startDate.setSeconds(0, 0);
                applyDateToSlot('start', startDate);
            }
            const endDate = new Date(startDate.getTime() + Number(btn.dataset.minutes) * 60000);
            applyDateToSlot('end', endDate);
            syncPickersAndButtons();
        });
    });

    // apply local default (today + now, end = +1 hour) ONLY for brand-new exams (no ?uuid=)
    // when editing an existing exam, wait for API hydration so we never overwrite saved UTC values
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

    // expose clean helper API for teacher_create_exam_1.js
    window.ExamSchedule = {
        // hydrate buttons from UTC ISO 8601 strings converted into browser local Date
        setRange(startIso, endIso) {
            const s = ACG.parseUtcDate(startIso);
            const e = ACG.parseUtcDate(endIso);
            applyDateToSlot('start', s);
            applyDateToSlot('end', e);
            syncPickersAndButtons();
        },
        // merge local date + time selections into standard UTC ISO 8601 strings ending with 'Z'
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
