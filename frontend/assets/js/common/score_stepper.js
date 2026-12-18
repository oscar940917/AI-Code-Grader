// Shared Progressive Rightward Score Stepper (+1..+80 / -1..-80)
// Default collapsed: +1/-1. Pointer enter expands first 3 tiers (1, 5, 10);
// gliding right over the rightmost visible column expands step-by-step up to 80;
// pointer leave collapses smoothly after 120ms debounce.
(function (root) {
    'use strict';

    const STEPS = Object.freeze([1, 5, 10, 20, 30, 40, 50, 60, 80]);
    const INITIAL_EXPAND_COUNT = 3; // 1, 5, 10
    const COLLAPSE_DEBOUNCE_MS = 120;

    function buildAnchor(inputEl, options = {}) {
        const min = Number.isFinite(Number(options.min))
            ? Number(options.min)
            : (inputEl.min !== '' && Number.isFinite(Number(inputEl.min)) ? Number(inputEl.min) : 0);
        const max = Number.isFinite(Number(options.max))
            ? Number(options.max)
            : (inputEl.max !== '' && Number.isFinite(Number(inputEl.max)) ? Number(inputEl.max) : null);

        const anchor = document.createElement('div');
        anchor.className = 'acg-stepper-anchor';
        anchor.dataset.visibleCount = '1';

        const rail = document.createElement('div');
        rail.className = 'acg-stepper-rail';
        rail.setAttribute('role', 'group');
        rail.setAttribute('aria-label', '分數快速微調');

        let visibleCount = 1;
        let collapseTimer = null;

        const cols = STEPS.map((step, idx) => {
            const col = document.createElement('div');
            col.className = 'acg-stepper-col' + (idx === 0 ? ' is-visible' : '');
            col.dataset.stepIndex = String(idx);

            const upBtn = document.createElement('button');
            upBtn.type = 'button';
            upBtn.className = 'acg-step-btn is-up';
            upBtn.dataset.delta = String(step);
            upBtn.textContent = `+${step}`;
            upBtn.title = `增加 ${step} 分`;
            upBtn.setAttribute('aria-label', `增加 ${step} 分`);

            const downBtn = document.createElement('button');
            downBtn.type = 'button';
            downBtn.className = 'acg-step-btn is-down';
            downBtn.dataset.delta = String(-step);
            downBtn.textContent = `-${step}`;
            downBtn.title = `減少 ${step} 分`;
            downBtn.setAttribute('aria-label', `減少 ${step} 分`);

            const applyDelta = (delta) => {
                if (inputEl.disabled || inputEl.readOnly) return;
                const current = Number(inputEl.value);
                const base = Number.isFinite(current) ? current : 0;
                let nextVal = Math.max(min, Math.round(base + delta));
                if (max !== null) nextVal = Math.min(max, nextVal);
                inputEl.value = String(nextVal);
                inputEl.dispatchEvent(new Event('input', { bubbles: true }));
                inputEl.dispatchEvent(new Event('change', { bubbles: true }));
            };

            upBtn.addEventListener('click', (e) => {
                e.preventDefault();
                applyDelta(step);
            });
            downBtn.addEventListener('click', (e) => {
                e.preventDefault();
                applyDelta(-step);
            });

            col.addEventListener('pointerenter', () => {
                if (inputEl.disabled) return;
                clearCollapseTimer();
                // Moving onto the rightmost currently visible column progressively reveals the next tier
                if (idx >= visibleCount - 1 && visibleCount < STEPS.length) {
                    setVisibleCount(visibleCount + 1);
                }
            });

            col.append(upBtn, downBtn);
            rail.append(col);
            return col;
        });

        function clearCollapseTimer() {
            if (collapseTimer) {
                clearTimeout(collapseTimer);
                collapseTimer = null;
            }
        }

        function getRightBoundary() {
            const vw = (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0)
                ? window.innerWidth
                : 1280;
            let bound = vw - 12;

            if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
                let cur = anchor.parentElement;
                while (cur && cur !== document.body && cur !== document.documentElement) {
                    const cs = window.getComputedStyle(cur);
                    const ox = cs?.overflowX;
                    if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') {
                        const r = cur.getBoundingClientRect?.();
                        if (r && Number.isFinite(r.right) && r.width > 0) {
                            bound = Math.min(bound, r.right - 8);
                        }
                    }
                    cur = cur.parentElement;
                }
            }
            return bound;
        }

        function adjustViewportFit() {
            if (visibleCount <= 1) {
                anchor.classList.remove('is-top-right', 'is-shifted-left');
                rail.style.left = '';
                rail.style.right = '';
                rail.style.transform = '';
                return;
            }

            const isBottomBank = Boolean(anchor.closest?.('[data-bank-pos="bottom"]'));
            anchor.classList.toggle('is-top-right', isBottomBank);

            const anchorRect = anchor.getBoundingClientRect
                ? anchor.getBoundingClientRect()
                : { left: 0, right: 32, width: 32 };
            const railRect = rail.getBoundingClientRect ? rail.getBoundingClientRect() : null;
            const targetWidth = 30 + (visibleCount - 1) * 34 + 4;
            const effectiveWidth = Math.max(
                targetWidth,
                railRect && Number.isFinite(railRect.width) && railRect.width > 0 ? railRect.width : 0
            );

            const rightBound = getRightBoundary();
            const leftBound = 12;

            if (isBottomBank) {
                // Float at upper-right above the anchor so nothing below is obstructed or clipped
                rail.style.left = 'auto';
                rail.style.transform = '';
                const naturalRight = Number.isFinite(anchorRect.right) ? anchorRect.right : (anchorRect.left + 32);
                const naturalLeft = naturalRight - effectiveWidth;
                if (naturalRight > rightBound) {
                    const shift = Math.ceil(naturalRight - rightBound);
                    rail.style.right = `${shift}px`;
                    anchor.classList.add('is-shifted-left');
                } else if (naturalLeft < leftBound) {
                    const pushRight = Math.ceil(leftBound - naturalLeft);
                    rail.style.right = `${-pushRight}px`;
                    anchor.classList.remove('is-shifted-left');
                } else {
                    rail.style.right = '0px';
                    anchor.classList.remove('is-shifted-left');
                }
                return;
            }

            // Standard mode: shift layout box left (via left: -Npx) whenever expanding would exceed rightBound,
            // preventing body / documentElement horizontal scrollbars completely.
            const overflow = (anchorRect.left + effectiveWidth) - rightBound;
            if (overflow > 0) {
                const maxShift = Math.max(0, anchorRect.left - leftBound);
                const shift = Math.min(Math.ceil(overflow), Math.floor(maxShift));
                rail.style.left = `${-shift}px`;
                rail.style.right = 'auto';
                rail.style.transform = '';
                anchor.classList.add('is-shifted-left');
            } else {
                rail.style.left = '';
                rail.style.right = '';
                rail.style.transform = '';
                anchor.classList.remove('is-shifted-left');
            }
        }

        function setVisibleCount(nextCount) {
            const clamped = Math.min(STEPS.length, Math.max(1, nextCount));
            visibleCount = clamped;
            anchor.dataset.visibleCount = String(clamped);
            anchor.classList.toggle('is-expanded', clamped > 1);
            cols.forEach((col, i) => {
                col.classList.toggle('is-visible', i < clamped);
            });
            adjustViewportFit();
        }

        anchor.addEventListener('pointerenter', () => {
            if (inputEl.disabled) return;
            clearCollapseTimer();
            if (visibleCount < INITIAL_EXPAND_COUNT) {
                setVisibleCount(INITIAL_EXPAND_COUNT);
            }
        });

        anchor.addEventListener('pointerleave', () => {
            clearCollapseTimer();
            collapseTimer = setTimeout(() => {
                setVisibleCount(1);
            }, COLLAPSE_DEBOUNCE_MS);
        });

        anchor.addEventListener('focusin', () => {
            if (inputEl.disabled) return;
            clearCollapseTimer();
            if (visibleCount < INITIAL_EXPAND_COUNT) {
                setVisibleCount(INITIAL_EXPAND_COUNT);
            }
        });

        anchor.addEventListener('focusout', (e) => {
            if (anchor.contains(e.relatedTarget)) return;
            clearCollapseTimer();
            collapseTimer = setTimeout(() => {
                setVisibleCount(1);
            }, COLLAPSE_DEBOUNCE_MS);
        });

        anchor.append(rail);
        return anchor;
    }

    /**
     * Wrap an <input type="number"> inside a .acg-score-field with the progressive stepper and optional unit label.
     * @param {HTMLInputElement} inputEl
     * @param {Object} [options]
     * @param {number} [options.min=0]
     * @param {number|null} [options.max=null]
     * @param {string} [options.unit='分']
     * @returns {HTMLDivElement}
     */
    function wrap(inputEl, options = {}) {
        inputEl.classList.add('acg-score-input');
        const field = document.createElement('div');
        field.className = 'acg-score-field';
        if (options.className) field.classList.add(...String(options.className).split(/\s+/).filter(Boolean));

        const anchor = buildAnchor(inputEl, options);
        field.append(inputEl, anchor);

        if (options.unit !== false) {
            const unit = document.createElement('span');
            unit.className = 'acg-score-unit';
            unit.textContent = options.unit ?? '分';
            field.append(unit);
        }
        return field;
    }

    /**
     * Attach the progressive stepper immediately after an existing mounted <input type="number">.
     * Idempotent: calling twice on the same input is a no-op.
     * @param {HTMLInputElement} inputEl
     * @param {Object} [options]
     */
    function attach(inputEl, options = {}) {
        if (!inputEl || inputEl.dataset.acgStepperAttached === '1') return inputEl?.parentElement || null;
        inputEl.dataset.acgStepperAttached = '1';
        inputEl.classList.add('acg-score-input');
        const parent = inputEl.parentElement;
        if (!parent) return wrap(inputEl, options);

        const field = document.createElement('div');
        field.className = 'acg-score-field';
        parent.insertBefore(field, inputEl);
        field.append(inputEl, buildAnchor(inputEl, options));
        if (options.unit) {
            const unit = document.createElement('span');
            unit.className = 'acg-score-unit';
            unit.textContent = options.unit;
            field.append(unit);
        }
        return field;
    }

    const api = {
        STEPS,
        INITIAL_EXPAND_COUNT,
        COLLAPSE_DEBOUNCE_MS,
        wrap,
        attach,
    };

    root.ScoreStepper = api;
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
