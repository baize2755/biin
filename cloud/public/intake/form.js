'use strict';

(() => {
    const el = id => document.getElementById(id);
    const form = el('expense-form');
    const fields = el('form-fields');
    const dialog = el('attachment-picker');
    const token = location.hash.slice(1);
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const entries = [];
    const currency = new Intl.NumberFormat('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    let config, openEntry, pickTarget, submitting = false, holderEdited = false;
    let recognitionQueue = Promise.resolve();
    const digits = value => value.normalize('NFKC').replace(/[\s-]/g, '');
    const invoiceKeys = ['invoiceNumber', 'invoiceTax', 'invoiceDate'];
    const pending = item => item.state === 'pending' || item.state === 'reading';
    const fileType = item => item.override || item.result?.use || '';

    function message(node, text) {
        node.textContent = text;
        node.hidden = !text;
    }

    function amountCents(raw) {
        if (!/^[0-9]{1,11}([.][0-9]{1,2})?$/.test(raw)) return 0;
        const cents = Math.round(Number(raw) * 100);
        return cents <= 1000000000000 ? cents : 0;
    }

    function money(cents) {
        return '¥ ' + currency.format(cents / 100);
    }

    function missingFields(entry, amount) {
        const {date, category, purpose, merchant} = entry.inputs;
        return [
            amount ? '' : '金额',
            category.value ? '' : '费用类别',
            date.value && date.value <= config.today ? '' : '发生日',
            purpose.value.trim() ? '' : '用途',
            merchant.value.trim() ? '' : '收款商家',
        ].filter(Boolean);
    }

    function refreshReview() {
        let total = 0, priced = 0, incomplete = 0;
        const numbers = new Map();
        entries.forEach((entry, index) => {
            const amount = amountCents(entry.inputs.amount.value);
            total += amount;
            if (amount) priced++;
            const missing = missingFields(entry, amount);
            if (missing.length) incomplete++;
            const reading = entry.files.some(pending);
            const sourceLabel = entry.files.find(item => item.result?.use)?.result.label;
            const title = entry.inputs.purpose.value.trim() || sourceLabel || entry.files[0]?.file.name || '手动费用';
            const when = entry.inputs.date.value;
            const shortDate = when ? Number(when.slice(5, 7)) + '月' + Number(when.slice(8, 10)) + '日' : '';
            const subtitle = [entry.inputs.category.value, shortDate, sourceLabel !== title ? sourceLabel : ''].filter(Boolean).join(' · ');
            const name = entry.node.querySelector('.expense-name');
            name.textContent = title;
            name.title = title;
            message(entry.node.querySelector('.expense-summary'), subtitle);
            entry.node.querySelector('.expense-amount').textContent = amount ? money(amount) : '—';
            entry.node.dataset.state = reading ? 'reading' : missing.length ? 'missing' : 'ready';
            const state = reading ? '识别中' : !amount ? '待填金额' : missing.length ? '待补 ' + missing.length + ' 项' : '';
            message(entry.node.querySelector('.expense-state'), state);
            showRecognition(entry, missing);
            const number = hasInvoice(entry) && entry.inputs.invoiceNumber.value.normalize('NFKC').replace(/\s/g, '').toUpperCase();
            if (/^[A-Z0-9-]{4,64}$/.test(number)) numbers.set(number, (numbers.get(number) || []).concat(index + 1));
        });
        const duplicates = Array.from(numbers.values()).filter(positions => positions.length > 1).flat();
        message(el('duplicate-invoice'), duplicates.length ? '第 ' + duplicates.join('、') + ' 条有相同票号，请核对是否重复报销。' : '');
        el('total').textContent = priced ? money(total) : '—';
        el('line-count').textContent = priced < entries.length ? '已填金额 · ' + priced + '/' + entries.length + ' 笔' : '报销合计';
        message(el('expenses-count'), entries.length ? entries.length + ' 笔' + (incomplete ? ' · ' + incomplete + ' 笔待补' : '') : '');
        el('empty-expenses').hidden = !!entries.length;
        el('add-expense').disabled = entries.length >= config.limits.lines;
        const remaining = entries.flatMap(entry => entry.files).filter(pending).length;
        message(el('batch-progress'), remaining ? '还有 ' + remaining + ' 份票据正在读取。' : '');
    }

    function expand(entry) {
        openEntry = entry;
        for (const row of entries) {
            row.toggle.setAttribute('aria-expanded', String(row === entry));
            row.body.hidden = row !== entry;
        }
    }

    function hasInvoice(entry) {
        return entry.files.some(item => fileType(item) === 'invoice');
    }

    function showRecognition(entry, missing) {
        const reading = entry.files.filter(pending).length;
        const failed = entry.files.find(item => item.state === 'failed');
        const unclear = entry.files.find(item => item.result && !item.result.use && !item.override);
        const dateAssumed = entry.files.some(item => item.result?.notice?.includes('暂按开票日')) &&
            entry.applied.has('date') && !entry.edited.has('date');
        const text = reading ? '正在读取票据信息…'
            : failed ? failed.error
            : unclear ? unclear.result.notice
            : entry.files.length && missing.length ? '请补填' + missing.join('、') + '。'
            : dateAssumed ? '费用发生日暂按开票日填写，可按实际情况修改。' : '';
        const box = entry.node.querySelector('.recognition-result');
        box.dataset.state = reading ? 'reading' : failed ? 'failed' : 'done';
        box.hidden = !text;
        box.querySelector('.recognition-message').textContent = text;
        box.querySelector('.retry-recognition').hidden = !!reading || !failed;
    }

    function queueProof(entry, item) {
        if (!item || pending(item) || submitting) return;
        const current = () => entry.files.includes(item) && entries.includes(entry);
        item.state = 'pending';
        showProofs(entry);
        recognitionQueue = recognitionQueue.then(async () => {
            if (!current()) return;
            item.state = 'reading';
            const upload = new FormData();
            upload.append('file', item.file, item.file.name);
            try {
                item.result = await request('recognize', upload);
                item.state = 'done';
            } catch (error) {
                item.state = 'failed';
                item.error = error.message || '暂时无法识别。可以继续手填。';
            }
            if (current()) showProofs(entry);
        });
    }

    function syncFields(entry) {
        const completed = entry.files.filter(item => Object.keys(item.result?.fields || {}).length);
        // A line can include supplementary proofs. Its values come from one document.
        const primary = completed.find(item => fileType(item) === 'invoice') || completed[0];
        const values = primary?.result.fields || {};
        const next = Object.fromEntries(Object.entries(values).filter(([key]) => !invoiceKeys.includes(key) || fileType(primary) === 'invoice'));
        for (const [key, value] of entry.applied) {
            if (next[key] !== value) {
                if (!entry.edited.has(key) && entry.inputs[key].value === value) entry.inputs[key].value = '';
                entry.applied.delete(key);
            }
        }
        for (const [key, value] of Object.entries(next)) {
            const input = Object.prototype.hasOwnProperty.call(entry.inputs, key) && entry.inputs[key];
            if (input && !input.value && !entry.edited.has(key) && typeof value === 'string') {
                input.value = value;
                if (input.value) entry.applied.set(key, input.value);
            }
        }
    }

    function showProofs(entry) {
        const has = hasInvoice(entry);
        const label = entry.node.querySelector('.proof-status');
        label.textContent = has ? '已附发票' : '待补票';
        label.classList.toggle('attached', has);
        entry.invoiceDetails.hidden = !has;
        for (const key of invoiceKeys) entry.inputs[key].disabled = !has;
        syncFields(entry);
        const list = entry.node.querySelector('.proof-list');
        list.textContent = '';
        list.hidden = !entry.files.length;
        for (const item of entry.files) {
            const row = document.createElement('li');
            const kind = document.createElement('span');
            kind.className = 'file-kind';
            kind.textContent = /\.pdf$/i.test(item.file.name) ? 'PDF' : '图片';
            kind.setAttribute('aria-hidden', 'true');
            const desc = document.createElement('div');
            desc.className = 'proof-file';
            const name = document.createElement('span');
            name.textContent = item.file.name;
            name.title = item.file.name;
            const meta = document.createElement('small');
            const size = item.file.size < 1024 * 1024 ? Math.max(1, Math.round(item.file.size / 1024)) + ' KB' : (item.file.size / (1024 * 1024)).toFixed(1) + ' MB';
            meta.textContent = size;
            const type = document.createElement('select');
            type.setAttribute('aria-label', '凭证类型 ' + item.file.name);
            const result = item.result;
            const initial = pending(item) ? '待识别' : (result?.label || '类型待确认');
            type.add(new Option(initial, ''));
            type.add(new Option(result?.use === 'invoice' && result.label !== '发票' ? result.label + '（发票）' : '发票', 'invoice'));
            type.add(new Option(result?.use === 'evidence' ? result.label : '其他凭证', 'evidence'));
            type.value = fileType(item);
            type.addEventListener('change', () => {
                item.override = type.value || null;
                showProofs(entry);
                entry.node.querySelectorAll('.proof-file select')[entry.files.indexOf(item)]?.focus({preventScroll:true});
            });
            desc.append(name, meta, type);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'text-button';
            remove.textContent = '移除';
            remove.setAttribute('aria-label', '移除 ' + item.file.name);
            remove.addEventListener('click', () => {
                entry.files = entry.files.filter(value => value !== item);
                message(entry.error, '');
                showProofs(entry);
            });
            row.append(kind, desc, remove);
            list.append(row);
        }
        refreshReview();
    }

    function enterLine(file) {
        const node = el('expense-template').content.firstElementChild.cloneNode(true);
        const inputs = {};
        for (const input of node.querySelectorAll('[data-key]')) inputs[input.dataset.key] = input;
        for (const category of config.categories) inputs.category.add(new Option(category, category));
        inputs.date.max = config.today;
        inputs.invoiceDate.max = config.today;
        const toggle = node.querySelector('.expense-toggle');
        const body = node.querySelector('.expense-body');
        body.id = 'expense-' + crypto.getRandomValues(new Uint32Array(2)).join('-');
        toggle.setAttribute('aria-controls', body.id);
        const entry = {node, inputs, toggle, body, files: [],
            invoiceDetails: node.querySelector('.invoice-details'), error: node.querySelector('.proof-error'),
            edited: new Set(), applied: new Map()};
        toggle.addEventListener('click', () => expand(openEntry === entry ? null : entry));
        node.querySelector('.remove-line').addEventListener('click', () => {
            if (entry.files.length && !window.confirm('移除这条费用和已选凭证？')) return;
            const index = entries.indexOf(entry);
            entries.splice(index, 1);
            node.remove();
            expand(null);
            refreshReview();
            const next = entries[Math.min(index, entries.length - 1)];
            (next?.toggle || el('add-expense')).focus();
        });
        node.addEventListener('input', event => {
            if (event.target.dataset.key) entry.edited.add(event.target.dataset.key);
            if (event.target === inputs.amount) inputs.amount.setCustomValidity('');
            refreshReview();
        });
        node.querySelector('.retry-recognition').addEventListener('click', () => queueProof(entry, entry.files.find(item => item.state === 'failed')));
        node.querySelector('.add-proof').addEventListener('click', event => showPicker({entry, trigger: event.currentTarget}));
        entries.push(entry);
        el('expense-lines').append(node);
        if (file) appendProofs(entry, [file]);
        else showProofs(entry);
        return entry;
    }

    function showPicker(target) {
        if (submitting) return;
        pickTarget = target;
        message(target.entry ? target.entry.error : el('batch-error'), '');
        el('picker-title').textContent = target.entry ? '添加票据或凭证' : '批量上传发票和凭证';
        el('picker-hint').textContent = '支持 PDF、JPG、PNG、WebP。每份最多 8 MB。选完由豆包识别。';
        document.body.classList.add('picker-open');
        if (typeof dialog.showModal === 'function') {
            dialog.showModal();
        } else {
            dialog.setAttribute('open', '');
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.classList.add('fallback-picker');
            el('picker-backdrop').hidden = false;
            el('close-picker').focus();
        }
    }

    function closePicker() {
        const target = pickTarget;
        pickTarget = null;
        if (typeof dialog.close === 'function' && dialog.open) dialog.close();
        else dialog.removeAttribute('open');
        el('picker-backdrop').hidden = true;
        document.body.classList.remove('picker-open');
        if (target) target.trigger.focus({preventScroll: true});
    }

    function attachmentProblem(files) {
        const unsupported = files.find(file => !/\.(pdf|jpe?g|png|webp)$/i.test(file.name));
        if (unsupported) return '暂不支持 ' + unsupported.name + '。请选择 PDF、JPG、PNG 或 WebP。';
        const invalidSize = files.find(file => file.size < 8 || file.size > config.limits.fileBytes);
        if (invalidSize) return '请确认“' + invalidSize.name + '”有内容且不超过 8 MB。';
        const existing = entries.flatMap(entry => entry.files);
        const bytes = existing.reduce((sum, item) => sum + item.file.size, 0) + files.reduce((sum, file) => sum + file.size, 0);
        if (files.length + existing.length > config.limits.files || bytes > config.limits.totalBytes) {
            return '一份报销最多 24 份凭证，合计不能超过 24 MB。';
        }
        return '';
    }

    function appendBatch(files) {
        const first = entries[0];
        const untouched = entries.length === 1 && !first.files.length && Object.values(first.inputs).every(input => !input.value);
        if (entries.length - Number(untouched) + files.length > config.limits.lines) {
            message(el('batch-error'), '最多填写 30 条费用，请分批处理。');
            return;
        }
        if (untouched) { first.node.remove(); entries.shift(); }
        files.forEach(enterLine);
        expand(null);
        refreshReview();
        const heading = el('expenses-title');
        heading.focus({preventScroll:true});
        heading.scrollIntoView({block:'start'});
    }

    function appendProofs(entry, files) {
        const added = files.map(file => ({file}));
        entry.files.push(...added);
        for (const item of added) queueProof(entry, item);
    }

    function selected(event) {
        const input = event.currentTarget;
        const files = Array.from(input.files);
        input.value = '';
        const target = pickTarget;
        if (!target || !files.length) return;
        closePicker();
        const notice = target.entry ? target.entry.error : el('batch-error');
        const problem = attachmentProblem(files);
        if (problem) { message(notice, problem); return; }
        if (!target.entry) { appendBatch(files); return; }
        const entry = target.entry;
        if (entry.files.length + files.length > config.limits.perLine) {
            message(notice, '每条费用最多 6 份凭证。');
            return;
        }
        appendProofs(entry, files);
    }

    async function request(endpoint, body) {
        let response, data;
        try {
            response = await fetch('./' + endpoint, {method: 'POST', body, credentials: 'omit', cache: 'no-store', redirect: 'error',
                headers: {'X-Reimbursement-Link': token, 'X-Submission-Nonce': nonce}});
            data = await response.json();
        } catch {
            throw Error(endpoint === 'recognize' ? '暂时连不上豆包，可保留附件并手填。' : '连接暂时中断，请稍后重试。');
        }
        if (!response.ok) throw Error(data.error || '操作暂未完成，请稍后重试。');
        return data;
    }

    function validForm() {
        if (!entries.length) {
            message(el('form-error'), '请先添加一笔费用。');
            el('add-expense').focus();
            return false;
        }
        const account = form.elements['bank-account'];
        account.setCustomValidity(account.value && !/^\d{8,35}$/.test(digits(account.value)) ? '请检查完整账号，保留开头的 0。' : '');
        for (const entry of entries) {
            const input = entry.inputs.amount;
            input.setCustomValidity(input.value && !amountCents(input.value) ? '请填写大于 0 的金额，最多两位小数。' : '');
        }
        const invalid = Array.from(form.elements).find(input => input.willValidate && !input.validity.valid);
        if (!invalid) return true;
        const entry = entries.find(row => row.node.contains(invalid));
        if (entry) expand(entry);
        for (let parent=invalid.parentElement; parent; parent=parent.parentElement) {
            if (parent.tagName === 'DETAILS') parent.open = true;
        }
        invalid.reportValidity();
        invalid.scrollIntoView({block: 'center'});
        return false;
    }

    for (const input of dialog.querySelectorAll('input[type=file]')) input.addEventListener('change', selected);
    el('close-picker').addEventListener('click', closePicker);
    el('picker-backdrop').addEventListener('click', closePicker);
    dialog.addEventListener('cancel', event => { event.preventDefault(); closePicker(); });
    dialog.addEventListener('click', event => { if (event.target === dialog) closePicker(); });
    document.addEventListener('keydown', event => {
        if (!pickTarget || !dialog.classList.contains('fallback-picker')) return;
        if (event.key === 'Escape') { event.preventDefault(); closePicker(); }
        if (event.key === 'Tab') {
            const inputs = Array.from(dialog.querySelectorAll('button,input'));
            const first = inputs[0], last = inputs[inputs.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    });
    form.addEventListener('change', event => {
        if (event.target.name !== 'contact-type') return;
        const isCompany = event.target.value === '单位';
        const input = form.elements['contact-name'];
        el('contact-name-label').textContent = isCompany ? '垫付单位全称' : '垫付人姓名';
        input.placeholder = isCompany ? '填写实际垫付单位的全称' : '填写实际垫付人的姓名';
        input.autocomplete = isCompany ? 'organization' : 'name';
        el('account-label').textContent = isCompany ? '对公账号' : '银行卡号';
        form.elements['bank-account'].placeholder = isCompany ? '可粘贴完整对公账号' : '可粘贴完整卡号';
    });
    form.elements['contact-name'].addEventListener('input', event => {
        if (!holderEdited) form.elements['bank-holder'].value = event.target.value;
    });
    form.elements['bank-holder'].addEventListener('input', () => { holderEdited = true; });
    form.elements['bank-account'].addEventListener('input', event => event.target.setCustomValidity(''));
    form.addEventListener('input', event => {
        if (!el('payout').contains(event.target)) return;
        const filled = ['contact-name', 'bank-holder', 'bank-name'].every(name => form.elements[name].value.trim()) &&
            /^\d{8,35}$/.test(digits(form.elements['bank-account'].value)) && form.elements['bank-consent'].checked;
        el('payout-state').textContent = filled ? '已填写' : '待填写';
    });
    el('add-expense').addEventListener('click', () => {
        if (entries.length >= config.limits.lines) return;
        const entry = enterLine();
        expand(entry);
        refreshReview();
        message(el('form-error'), '');
        entry.inputs.amount.focus();
    });
    el('batch-upload').addEventListener('click', event => showPicker({trigger: event.currentTarget}));

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submitting || !validForm()) return;
        if (entries.some(entry => entry.files.some(pending)) &&
            !window.confirm('还有票据正在识别。现在提交会采用当前已填写的内容，继续提交吗？')) return;
        const upload = new FormData();
        let part = 0;
        const contact = {type: form.elements['contact-type'].value, name: form.elements['contact-name'].value,
            phone: form.elements['contact-phone'].value, email: form.elements['contact-email'].value};
        const payment = {holderName: form.elements['bank-holder'].value, bankName: form.elements['bank-name'].value,
            accountNumber: digits(form.elements['bank-account'].value), consent: form.elements['bank-consent'].checked};
        const lines = entries.map(entry => {
            const row = {};
            for (const [key, input] of Object.entries(entry.inputs)) row[key] = input.disabled ? '' : input.value;
            row.receiptStatus = hasInvoice(entry) ? '已取得发票' : '待补票';
            row.attachments = entry.files.map(item => {
                const key = 'file-' + (part++);
                upload.append(key, item.file, item.file.name);
                return {part: key, use: fileType(item) || 'evidence'};
            });
            return row;
        });
        upload.append('submission', JSON.stringify({contact, payment, lines}));
        const error = el('form-error');
        message(error, '');
        submitting = true;
        fields.disabled = true;
        el('submit').textContent = '正在提交…';
        try {
            const reply = await request('submit', upload);
            form.reset();
            entries.length = 0;
            el('expense-lines').textContent = '';
            form.hidden = true;
            el('receipt-code').textContent = reply.receipt;
            el('expires').hidden = true;
            el('submitted').hidden = false;
            el('submitted').focus();
            history.replaceState(null, '', location.pathname);
        } catch (failure) {
            message(error, failure.message || '提交暂未完成，请稍后重试。');
            error.focus();
        } finally {
            submitting = false;
            fields.disabled = false;
            el('submit').textContent = '提交报销';
        }
    });

    window.addEventListener('hashchange', () => location.reload());
    el('wechat-hint').hidden = !/MicroMessenger/i.test(navigator.userAgent);
    (async () => {
        try {
            if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw Error('报销链接不完整，请联系发起人重新发送。');
            config = await request('context');
            message(el('project-label'), config.label);
            const expires = new Date(config.expiresAt).toLocaleString('zh-CN', {
                timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
            });
            message(el('expires'), '填写截止 ' + expires);
            refreshReview();
            form.hidden = false;
            el('screen-status').hidden = true;
        } catch (failure) {
            message(el('screen-status'), failure.message || '暂时无法打开表单，请稍后重试。');
        }
    })();
})();
