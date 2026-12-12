const EXCEL_PATH = new URL("../report/bao-cao.xlsx", import.meta.url).href;
const JSON_PATH = new URL("../data/bao-cao.json", import.meta.url).href;

function numberOrZero(value) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function findHeaderRow(rows) {
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
        const text = rows[i].map(v => String(v ?? "").toUpperCase()).join(" | ");
        if (text.includes("TÊN DA TRONG") && text.includes("TỔNG") && text.includes("TỶ LỆ")) {
            return i;
        }
    }
    return 9; // dòng Excel 10 nếu index tính từ 0
}

// tìm ngày trên báo cáo
function findReportDate(rows) {
    for (const row of rows) {
        for (const cell of row) {
            if (cell == null) continue;

            const text = String(cell);

            const match = text.match(
                /Tính đến ngày\s+(\d{1,2}\/\d{1,2}\/\d{4})/i
            );

            if (match) {
                return match[1];
            }
        }
    }
    return "Không xác định";    // Mặc định nếu không tìm thấy
}
// Tìm nhãn ước chi tháng trong phần tiêu đề Excel
function findEstimateMonth(rows) {
    for (const row of rows) {
        for (const cell of row) {
            if (cell == null) continue;

            const text = String(cell);

            const match = text.match(
                /Ước chi.*?tháng\s+(\d{1,2}\/\d{4})/i
            );

            if (match) return match[1];
        }
    }

    return "Không xác định";
}

// Các tiêu đề QĐ hiện nằm ở dòng ngay dưới nhóm tiêu đề chính.
function findCapitalDecisionColumns(rows, headerIndex) {
    // Không khóa cứng cột O-V: tự tìm mọi cột có tiêu đề bắt đầu bằng "QĐ".
    const columns = [];
    // Quét rộng từ dòng headerIndex - 2 đến headerIndex + 4
    const startRow = Math.max(0, headerIndex - 2);
    const endRow = Math.min(rows.length, headerIndex + 5);

    for (let r = startRow; r < endRow; r++) {
        const row = rows[r] || [];

        // Quét từ cột M (index 12) trở đi (thay vì cố định cột O index 14)
        for (let col = 4; col < row.length; col++) {
            const header = String(row[col] ?? "").replace(/\s+/g, " ").trim();

            // Nhận diện linh hoạt: "QĐ, QD, Quyết định, Qđ,..." ko phân biệt hoa thường
            if (/^(QĐ|QD|Quyết định|ĐC|Điều chỉnh)(?=\s|\d|$)/i.test(header)) {
                // Tránh thêm trùng cột nếu đã quét trúng ở dòng trên
                if (!columns.some(c => c.index === col)) {
                    columns.push({ index: col, label: header });
                }
            }
        }


    }

    // QĐ 7968 thay thế khoản điều chỉnh nội bộ AS đã ghi nhận trước đó.
    // Không đưa AS vào lịch sử cùng BA để tránh tính trùng.
    if (columns.some(c => c.index === 52)) {
        return columns.filter(c => c.index !== 44).sort((a,b) => a.index-b.index);
    }
    return columns.sort((a,b) => a.index-b.index);
}
function getCapitalPlanHistory(row, decisionColumns) {
    return decisionColumns
        .map(item => ({
            label: item.label,
            value: numberOrZero(row[item.index])
        }))
        .filter(item => item.value !== 0);
}

function findSection(row, current) {
    const a = row[0];
    const b = row[1];

    if (typeof a === "string" && b && !row[2]) {
        const text = String(b).trim();
        if (
            text.toUpperCase().includes("DỰ ÁN") ||
            text.toUpperCase().includes("CÔNG TRÌNH") ||
            text.toUpperCase().includes("DA")
        ) {
            return text;
        }
    }
    return current;
}

function normalizeRows(rows, decisionColumns, hasNewPeriod, hasPeriod1112) {
    const headerIndex = findHeaderRow(rows);
    const data = [];
    let category = "Khác";

    for (let i = headerIndex + 2; i < rows.length; i++) {
        const row = rows[i] || [];
        category = findSection(row, category);

        // điều kiện dữ liệu hiển thị: STT phải là số thực sự tồn tại, tên dự án phải là chuỗi
        if (
            row[0] == null ||
            row[0] === "" ||
            !Number.isFinite(Number(row[0])) || !/^\d{7}$/.test(String(row[2] ?? "").trim()) || !row[1] || typeof row[1] !== "string") { continue; }

        // ------------- CÁC CỘT CẦN ĐƯỢC CẬP NHẬT CHÍNH XÁC THEO FILE BAO-CAO.XLSX -------------

        // Tỷ lệ % KHV ở Cột Q (Index 16)
        const rateKHV = typeof row[17] === "number" ? row[17] * 100 : null;

        // Tỷ lệ Cam kết ở Cột R (Index 17)
        const rateCommitment = typeof row[18] === "number" ? row[18] * 100 : null;

        // Hoặc cộng trực tiếp các cột QĐ điều chỉnh trong file mới (Cột F đến L - Index 5 đến 11):
        const capitalAdjustment = decisionColumns.filter(c => c.index !== 4).reduce((sum,c) => sum + Math.min(0, numberOrZero(row[c.index])), 0);

        data.push({
            // Mã dự án ở Cột C (Index 2) - (đã loại bỏ các cột KHV các năm cũ 2017–2024)
            id: row[2] || `project-${i}`, // lấy mã dự án làm id hệ thống
            stt: data.length + 1,   // auto render cột STT
            capitalPlan: getCapitalPlanHistory(row, decisionColumns),
            name: String(row[1]).trim(),  // Tên dự án ở Cột B (Index 1)
            code: row[2] == null ? "" : String(row[2]).trim(),
            category,
            capitalAdjustment: capitalAdjustment,  // BẮT BUỘC có dòng này để nhận ra số âm

            // Cột M - TỔNG KHV NĂM 2026 ĐÃ GIAO (Index 12)
            khv: numberOrZero(row[12]),
            commitment2026: numberOrZero(row[3]),

            // Cột N - Số giải ngân đến cuối kỳ trước (Index 13)
            paidPrevious: numberOrZero(row[13]),

            // Cột O - Số giải ngân trong tuần (Index 14)
            paidPeriod: hasPeriod1112 ? [60,61,62].reduce((sum,i)=>sum+numberOrZero(row[i]),0) : hasNewPeriod ? numberOrZero(row[53]) : numberOrZero(row[45]) + numberOrZero(row[46]),
            decision7968: numberOrZero(row[52]),
            decision1112: numberOrZero(row[59]),
            paidPeriod0712: numberOrZero(row[60]),
            paidPeriod0812: numberOrZero(row[61]),
            paidPeriod091112: numberOrZero(row[62]),
            forecastAdditional1112: numberOrZero(row[63]),
            forecastTotal1112: numberOrZero(row[64]),
            forecastRemaining1112: numberOrZero(row[65]),
            forecastRate1112: typeof row[66] === "number" ? row[66]*100 : null,
            paidPeriod0412: numberOrZero(row[53]),
            estimateTo0712: numberOrZero(row[54]),
            estimateTo1512: numberOrZero(row[55]),
            estimateTotal1512: numberOrZero(row[56]),
            remainingAfter1512: numberOrZero(row[57]),
            rateTo1512: typeof row[58] === "number" ? row[58] * 100 : null,

            // Cột P - TỔNG SỐ GIẢI NGÂN ĐẾN NGÀY BÁO CÁO (Index 15)
            paidTotal: numberOrZero(row[16]),

            rateKHV,
            rateCommitment,

            // Cột S - Ước chi trong tháng (Index 18)
            estimateMonth: numberOrZero(row[19]),

            // Cột T - Số đã chi trong tháng (Index 19)
            remainingMonth: numberOrZero(row[21]),

            // Cột X - Số còn phải giải ngân so với ngày BC (Index 23)
            remaining: numberOrZero(row[24]),

            // Cột Y, Z (Index 24, 25)
            estimateFuture1: numberOrZero(row[24]),
            estimateFuture2: numberOrZero(row[25]),

            // Cột AA, AB (Index 26, 27)
            estimateTo15Jan: numberOrZero(row[26]),
            estimateTo31May: numberOrZero(row[27]),

            // Cột AC, AD (Index 28, 29)
            remainingOldRule: numberOrZero(row[28]),
            rateOldRule: typeof row[29] === "number" ? row[29] * 100 : null,

            // Cột AF - Số tiền còn phải giải ngân (Index 31)
            paidRemaining: numberOrZero(row[31]),

            // Cột AG - Cán bộ Kỹ thuật (Index 32)
            officer: row[32] == null ? "" : String(row[32]).trim(),

            // Cột AH - Ghi chú (Index 33)
            note: row[34] == null ? "" : String(row[34]).trim(),
            // Cột AI - Hiện trạng hồ sơ (Index 34)
            documentStatus: row[35] == null ? "" : String(row[35]).trim(),
            accountant: String(row[33] ?? "").trim(),
        });
    }

    return data;
}

export async function loadReportFromExcel() {
    if (typeof XLSX === "undefined") {
        throw new Error("SheetJS chưa được tải.");
    }

    const response = await fetch(encodeURI(EXCEL_PATH), { cache: "no-store" });

    if (!response.ok) {
        throw new Error(`Không đọc được Excel: HTTP ${response.status}`);
    }

    const buffer = await response.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });

    //const sheetName = workbook.SheetNames[0];
    //const sheet = workbook.Sheets[sheetName];

    // Chọn sheet "BAO CAO 18-09-2026" nếu có, hoặc lấy sheet cuối cùng thay vì sheet đầu tiên
    // Chọn sheet báo cáo mới nhất theo ngày trong nội dung, chỉ nhận cấu trúc chuẩn Dashboard.
    const candidates = workbook.SheetNames.filter(name => /^BAO\s*CAO/i.test(name)).map(name => {
        const sheet = workbook.Sheets[name];
        const rows = XLSX.utils.sheet_to_json(sheet, {header: 1, defval: null, raw: true});
        const date = findReportDate(rows);
        const parts = date.split('/').map(Number);
        const stamp = parts.length === 3 ? Date.UTC(parts[2], parts[1]-1, parts[0]) : -1;
        const header = rows[findHeaderRow(rows)] || [];
        const valid = /KHV/i.test(String(header[12])) && /TỔNG.*GIẢI NGÂN/is.test(String(header[16])) && /TỶ LỆ/i.test(String(header[17]));
        return {name, sheet, rows, stamp, valid};
    }).filter(x => x.valid && x.stamp >= 0).sort((a,b) => b.stamp-a.stamp);
    if (!candidates.length) throw new Error("Không tìm thấy sheet báo cáo đúng cấu trúc A–AZ.");
    const {name: sheetName, sheet, rows} = candidates[0];
    const remainingCell = sheet["Y12"];
    if (!remainingCell || remainingCell.t === 'e' || typeof remainingCell.v !== 'number') throw new Error("Y12 không có số tổng hợp lệ.");
    const totalRemainingX12 = remainingCell.v;
    for (const address of ["D12","M12","Q12","R12","S12","Y12"]) {
        if (sheet[address]?.t === "e" || !Number.isFinite(sheet[address]?.v)) throw new Error(`${address} thiếu giá trị tổng chính thức; hãy tính lại và lưu Excel.`);
    }
    const officialTotals = {
        khv: numberOrZero(sheet["M12"]?.v),

        commitment2026: numberOrZero(sheet["D12"]?.v),

        paidTotal: numberOrZero(sheet["Q12"]?.v),

        rateKHV: numberOrZero(sheet["R12"]?.v) * 100,

        rateCommitment: numberOrZero(sheet["S12"]?.v) * 100,

        remaining: numberOrZero(sheet["Y12"]?.v)
    };

    const headerIndex = findHeaderRow(rows);
    const decisionColumns = findCapitalDecisionColumns(rows, headerIndex);
    const reportDate = findReportDate(rows);
    const estimateMonth = "11–15/12/2026";
    const hasNewPeriod = reportDate === "04/12/2026" || rows.slice(0, 12).some(row => /giải ngân.*04[\/–-]12/i.test(String(row[53] ?? "")));
    if (hasNewPeriod && !decisionColumns.some(c => c.index === 52 && /7968/.test(c.label))) throw new Error("Thiếu tiêu đề QĐ 7968 tại BA.");
    if (hasNewPeriod && !rows.slice(0,12).some(row => /04[\/–-]12/.test(String(row[53] ?? "")))) throw new Error("Thiếu tiêu đề giải ngân 04/12 tại BB.");
    const hasPeriod1112 = reportDate === "11/12/2026";
    if (hasPeriod1112 && ![60,61,62].every(i => rows.slice(0,12).some(row => /giải ngân/i.test(String(row[i] ?? ""))))) throw new Error("Thiếu tiêu đề BI–BK.");
    const projects = normalizeRows(rows, decisionColumns, hasNewPeriod, hasPeriod1112);
    if (!projects.length || new Set(projects.map(p=>p.code)).size !== projects.length) throw new Error("Danh sách dự án rỗng hoặc trùng mã");

    return {
        source: "excel",
        sheetName,
        reportDate,
        estimateMonth,
        unit: "triệu đồng",
        capitalDecision: decisionColumns,
        totalRemainingX12,
        officialTotals,
        projects
    };
}

export async function loadReportFromJson() {
    const response = await fetch(JSON_PATH, { cache: "no-store" });

    if (!response.ok) {
        throw new Error(`Không đọc được JSON: HTTP ${response.status}`);
    }

    const json = await response.json();

    return {
        source: "json",
        sheetName: json.meta?.sourceSheet || json.meta?.sheetName || "Không xác định",
        reportDate: json.meta?.reportDate || "Không xác định",
        estimateMonthLabel: "Không xác định",
        capitalDecisionColumns: [],
        unit: json.meta?.unit || "triệu đồng",
        projects: json.projects || []
    };
}

export async function loadReport() {
    try {
        return await loadReportFromExcel();
    } catch (excelError) {
        console.warn("Excel không đọc được, chuyển sang JSON:", excelError);
        return await loadReportFromJson();
    }
}
