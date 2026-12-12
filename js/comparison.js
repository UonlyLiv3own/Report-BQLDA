// Mapping riêng cho hai báo cáo gốc, không ảnh hưởng excel.js.
const periods = [
    { path: new URL('../report/BC 04-12-2026.xlsx', import.meta.url), sheet: 'BAO CAO04-12-2026', date: '04/12/2026', khv: 15, paid: 22 },
    { path: new URL('../report/BC 11-12-2026.xlsx', import.meta.url), sheet: 'BAO CAO 11-12-2026', date: '11/12/2026', khv: 16, paid: 26, period: [23,24,25] }
];
const fmt = n => n.toLocaleString('vi-VN', {maximumFractionDigits: 3});
const signed = n => (n > 0 ? '+' : '') + fmt(n);
const round = n => Math.round(n * 1000) / 1000;
async function readPeriod(config) {
    const response = await fetch(config.path, {cache: 'no-store'});
    if (!response.ok) throw new Error(`Không đọc được ${config.path}`);
    const book = XLSX.read(await response.arrayBuffer(), {type: 'array'});
    const sheet = book.Sheets[config.sheet];
    if (!sheet) throw new Error(`Không tìm thấy sheet ${config.sheet}`);
    const rows = XLSX.utils.sheet_to_json(sheet, {header: 1, raw: true, defval: null});
    const map = new Map();
    for (const row of rows.slice(11)) {
        const code = String(row[2] ?? '').trim();
        if (!/^\d{7}$/.test(code) || !Number.isFinite(row[0]) || typeof row[1] !== 'string') continue;
        if (map.has(code)) throw new Error(`Trùng mã ${code} tại kỳ ${config.date}`);
        const number = index => {
            const v = row[index];
            if (v == null || v === '') return 0;
            if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Giá trị không hợp lệ: ${code}, kỳ ${config.date}`);
            return v;
        };
        map.set(code, {code, name: row[1], khv: number(config.khv), paid: number(config.paid), period: config.period == null ? null : config.period.reduce((sum,i)=>sum+number(i),0)});
    }
    if (!map.size) throw new Error(`Không có dự án tại kỳ ${config.date}`);
    return map;
}
function renderTable(id, rows) {
    const body = document.getElementById(id + 'Rows');
    const foot = document.getElementById(id + 'Total');
    body.replaceChildren(); foot.replaceChildren();
    const add = (parent, values, total = false) => {
        const tr = parent.insertRow();
        values.forEach((value, i) => {
            const td = tr.insertCell(); td.textContent = value;
            if (i >= 2) td.className = 'table-number';
            if (i >= 4) td.classList.add(String(value).startsWith('-') ? 'comparison-negative' : 'comparison-positive');
        });
    };
    for (const r of rows) add(body, [r.code, r.name, fmt(r.before), fmt(r.after), signed(r.delta), ...(id === "paid" ? [fmt(r.period)] : [])]);
    if (!rows.length) { const cell = body.insertRow().insertCell(); cell.colSpan = id === "paid" ? 6 : 5; cell.textContent = 'Không có dự án phát sinh.'; }
    const sum = key => round(rows.reduce((a,r) => a+r[key],0));
    add(foot, ['', 'Tổng cộng', fmt(sum('before')), fmt(sum('after')), signed(sum('delta')), ...(id === 'paid' ? [fmt(sum('period'))] : [])], true);
    document.getElementById(id+'Summary').textContent = `${rows.length} dự án · Đơn vị: triệu đồng`;
}
export async function loadPeriodComparison() {
        const [old, current] = await Promise.all(periods.map(readPeriod));
        const capital = [], paid = [], unmatched = [];
        for (const [code, p] of current) {
            const prev = old.get(code);
            if (!prev) { unmatched.push(code); continue; }
            for (const [field, target] of [['khv',capital],['paid',paid]]) {
                const delta = round(p[field]-prev[field]);
                if (delta || (field === "paid" && p.period)) target.push({code,name:p.name,before:prev[field],after:p[field],delta,period:p.period});
            }
        }
        for (const code of old.keys()) if (!current.has(code)) unmatched.push(code);
        return {capital, paid, unmatched};
}
export async function renderPeriodComparison(report) {
    const status = document.getElementById('comparisonStatus');
    try {
        const {capital, paid, unmatched} = await loadPeriodComparison();
        renderTable('increase',capital.filter(r=>r.delta>0).sort((a,b)=>b.delta-a.delta));
        renderTable('decrease',capital.filter(r=>r.delta<0).sort((a,b)=>a.delta-b.delta));
        renderTable('paid',paid.filter(r=>r.delta>0 || r.period>0).sort((a,b)=>b.delta-a.delta));
        const corrections = paid.filter(r=>r.delta<0);
        status.textContent = `So sánh báo cáo 04/12 → 11/12/2026. ` + (report?.reportDate !== periods[1].date || report?.source !== "excel" ? "Lưu ý: Dashboard chính chưa dùng Excel 11/12. " : "") +
            (unmatched.length ? `Mã chưa ghép: ${unmatched.join(', ')}. ` : '') +
            `Có ${corrections.length} dự án giảm lũy kế. Tổng phát sinh kỳ này: ${fmt(round(paid.reduce((a,r)=>a+r.period,0)))} triệu. Chênh lệch lũy kế ròng: ${signed(round(paid.reduce((a,r)=>a+r.delta,0)))} triệu; Chênh lệch lũy kế có thể gồm điều chỉnh số liệu kỳ trước.`;
    } catch (error) { status.textContent = `Chưa thể so sánh: ${error.message}`; }
}
