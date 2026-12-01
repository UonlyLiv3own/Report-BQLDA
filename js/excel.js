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
    return "25/09/2026";    // Mặc định nếu không tìm thấy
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

    return columns;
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

function normalizeRows(rows, decisionColumns) {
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
            paidPeriod: numberOrZero(row[45]) + numberOrZero(row[46]),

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
    const targetSheetName = "BAO CAO 30-11-2026";
    const sheetName = workbook.SheetNames.includes(targetSheetName)
        ? targetSheetName
        : workbook.SheetNames[workbook.SheetNames.length - 1]; // Lấy sheet mới nhất ở cuối

    const sheet = workbook.Sheets[sheetName];
    // Lấy trực tiếp giá trị ô X12 trong Excel
    const totalRemainingX12 = numberOrZero(
        sheet["Y12"]?.v
    );

    if (!sheet) {
        throw new Error("Không tìm thấy sheet trong file Excel.");
    }

    const rows = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        defval: null,
        raw: true
    });

    const headerIndex = findHeaderRow(rows);
    const decisionColumns = findCapitalDecisionColumns(rows, headerIndex);
    const reportDate = findReportDate(rows);
    const estimateMonth = "11–15/12/2026";
    const projects = normalizeRows(rows, decisionColumns);
    if (!projects.length || new Set(projects.map(p=>p.code)).size !== projects.length) throw new Error("Danh sách dự án rỗng hoặc trùng mã");

    return {
        source: "excel",
        sheetName,
        reportDate,
        estimateMonth,
        unit: "triệu đồng",
        capitalDecision: decisionColumns,
        totalRemainingX12,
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
