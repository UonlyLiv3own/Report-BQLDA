import { renderPeriodComparison, loadPeriodComparison } from "./comparison.js";

import { loadReport } from "./excel.js";
import {
    calculateRate,
    getStatus,
    formatBillion,
    formatMillion,
    formatPercent,
    truncateString
} from "./calculations.js";
import {
    createProgressChart,
    createCategoryChart,
    createDisbursementChangeChart,
    createRateByProjectChart,
    createCapitalPlanChart
} from "./charts.js";
import { renderProjectTable, displayProjectAmounts, formatDisplayMillion } from "./table.js";

let report = null;

document.addEventListener("DOMContentLoaded", async () => {
    try {
        await loadVersion();        
        report = await loadReport();

        // THÊM DÒNG NÀY ĐỂ DEBUG TRÊN F12 CONSOLE
        window.report = report;

        /* Đoạn debug để biết chính xác lỗi nằm ở đâu */
        console.log("========== REPORT ==========");
        console.log(report);
        console.log("source:", report?.source);
        console.log("sheetName:", report?.sheetName);
        console.log("reportDate:", report?.reportDate);
        console.log("projects:", report?.projects);
        console.log("project count:", report?.projects?.length);
        console.log("============================");
        
        document.body.classList.add("data-loaded");
        /* run web sau đó F12 → Console */

        const page = document.body.dataset.page;

        if (page === "landing" || !page) renderLandingInfo(); // Gọi khi ở trang index/landing
        if (page === "overview") await initOverview();
        if (page === "projects") initProjects();
        if (page === "progress") initProgress();
        if (page === "detail") initDetail();

    } catch (error) {
        console.error(error);
        showGlobalError(error.message);
    }
});
// setText() này để cập nhật tất cả phần tử có cùng tên ID
function setText(id, value) {
    document.querySelectorAll(`[id="${id}"]`).forEach(el => {
        el.textContent = value;
    });
}
/* hàm này chỉ lấy phần tử đầu tiên, nếu 1 page truy vấn 2 lần ID thì ID thứ 2 sẽ ko lấy đc giá trị
function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}*/

function showGlobalError(message) {
    const box = document.getElementById("appError");
    if (!box) return;

    box.hidden = false;
    box.textContent =
        "Không tải được dữ liệu. Hãy kiểm tra bạn đang chạy bằng Live Server và file Excel nằm trong thư mục report/. Chi tiết: " +
        message;
}
// Hiển thị ngày báo cáo trên trang chủ
function renderLandingInfo() {     
    if (document.getElementById("baocao")) {
        setText("baocao", report.reportDate || "—");
    }
}

function renderCommonInfo() {
    setText("reportDate", report.reportDate);
    setText("sourceSheet", report.source === "json" ? `JSON dự phòng — ${report.sheetName}` : report.sheetName);
    if (report.source === "json") showGlobalError("Đang dùng JSON dự phòng, không dùng số liệu này để báo cáo chính thức.");
    setText("projectCount", report.projects.length);
    setText("reUpdated", report.reportDate || "—");
    setText("estimateMonthLabel",`Ước chi tháng ${report.estimateMonth}`);
}

async function loadVersion() {
    try {
        const response = await fetch("../data/version.json", {
            cache: "no-store"
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const version = await response.json();

        if (!version.updatedAt) {
            return;
        }

        const date = new Date(version.updatedAt);

        const formatted = date.toLocaleDateString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            /*hour: "2-digit",
            minute: "2-digit"       -- hiển thị thêm giờ đổi thành date.toLocaleString(...)*/
        });

        setText("lastUpdated", formatted);

    } catch (error) {
        console.warn("Không đọc được version.json:", error);
    }
}

async function initOverview() {
    renderCommonInfo();

    const projects = report.projects;
    const official = report.officialTotals;
    const total = projects.reduce((a, p) => {
        a.khv += p.khv || 0;
        a.commitment += p.commitment2026 || 0;
        a.paid += p.paidTotal || 0;
        a.remaining += p.remaining || 0;
        a.period += p.paidPeriod || 0;
        return a;
    }, { khv: 0, commitment: 0, paid: 0, remaining: 0, period: 0 });

    // KPI ưu tiên dòng tổng chính thức của Excel; JSON dự phòng vẫn dùng tổng chi tiết.
    const khv = official?.khv ?? total.khv;
    const commitment = official?.commitment2026 ?? total.commitment;
    const paid = official?.paidTotal ?? total.paid;
    const remaining = official?.remaining ?? report.totalRemainingX12 ?? total.remaining;
    const rate = official?.rateKHV ?? calculateRate(total.paid, total.khv);
    const commitmentRate = official?.rateCommitment ?? calculateRate(total.paid, total.commitment);

    // Làm tròn đến triệu đồng khi hiển thị KPI; giữ nguyên dữ liệu gốc.
    const formatOfficialMillion = value => value.toLocaleString("vi-VN", {
        maximumFractionDigits: 0
    });

    setText("totalKHV", `${formatOfficialMillion(khv)} Triệu`);
    setText("totalPaid", `${formatOfficialMillion(paid)} Triệu`);
    setText("totalCommitment", `${formatOfficialMillion(commitment)} Triệu`);
    setText("totalCommitmentRate", commitment > 0 ? formatPercent(commitmentRate) : "—");
    setText("totalRemaining", `${formatOfficialMillion(remaining)} Triệu`);
    setText("totalRate", formatPercent(rate));
    setText("progressRate", formatPercent(rate));
    setText("periodPaid", `${formatMillion(total.period)} triệu`);

    const progress = document.getElementById("progressBar");
    if (progress) progress.style.width = `${Math.min(rate, 100)}%`;

    createProgressChart("progressChart", rate);

    const categories = {};
    projects.forEach(p => {
        if (!categories[p.category]) {
            categories[p.category] = { category: p.category, khv: 0, paid: 0 };
        }
        categories[p.category].khv += p.khv || 0;
        categories[p.category].paid += p.paidTotal || 0;
    });

    const categoryData = Object.values(categories)
        .sort((a, b) => b.khv - a.khv);

    createCategoryChart("categoryChart", categoryData);

    const topRemaining = [...projects]
        .sort((a, b) => (b.remaining || 0) - (a.remaining || 0))
        .slice(0, 8);

    try {
        const {paid, unmatched} = await loadPeriodComparison();
        if (unmatched.length) throw new Error(`Mã chưa ghép: ${unmatched.join(', ')}`);
        const top = paid.filter(p=>p.delta>0).sort((a,b)=>b.delta-a.delta).slice(0,10);
        createDisbursementChangeChart("remainingChart", top);
        if (!top.length) setText("changeChartStatus", "Không có dự án tăng giải ngân lũy kế.");
    } catch (error) {
        setText("changeChartStatus", `Không tải được dữ liệu so sánh: ${error.message}`);
    }

    renderRankList("topPaidList",
        [...projects].sort((a,b) => (b.rateKHV ?? 0) - (a.rateKHV ?? 0)).slice(0, 5),
        p => formatPercent(displayProjectAmounts(p).rate)
    );

    renderRankList("topRemainingList",
        topRemaining.slice(0, 5),
        p => `${formatDisplayMillion(displayProjectAmounts(p).remaining)} triệu`
    );
}

function renderRankList(id, items, valueFn) {
    const el = document.getElementById(id);
    if (!el) return;

    el.innerHTML = items.map((p, index) => `
        <li>
            <div class="rank">${index + 1}</div>
            <div class="rank-name">${escapeHtml(p.name)}</div>
            <div class="rank-value">${valueFn(p)}</div>
        </li>
    `).join("");
}

function initProjects() {
    renderCommonInfo();

    const search = document.getElementById("searchInput");
    const category = document.getElementById("categoryFilter");
    const status = document.getElementById("statusFilter");
    const officer = document.getElementById("officerFilter");
    const table = document.getElementById("projectTable");
    let page = 1;
    // tạo danh sách nhóm dự án
    const categories = [...new Set(report.projects.map(p => p.category))]
        .filter(Boolean)
        .sort();
    // tạo danh sách cán bộ
    const officers = [...new Set(
        report.projects
            .map(p => p.officer)
            .filter(Boolean)
    )]
    .sort((a, b) => a.localeCompare(b, "vi"));

    // thêm option cho nhóm DA
    category.innerHTML =
        `<option value="all">Tất cả nhóm</option>` +
        categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    // thêm option cho ds cán bộ
    officer.innerHTML =
        `<option value="all">Tất cả Cán bộ</option>` +
        officers
            .map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join("");

    function refresh() {
        const filtered = report.projects.filter(p => {
            const q = search.value.trim().toLowerCase();
            const matchQ =
                !q ||
                p.name.toLowerCase().includes(q) ||
                String(p.code).toLowerCase().includes(q);

            const matchCat =
                category.value === "all" || p.category === category.value;

            const matchStatus =
                status.value === "all" || 
                getStatus(p).key === status.value;

            const matchOfficer =
                officer.value === "all" ||
                p.officer === officer.value;

            return matchQ && matchCat && matchStatus && matchOfficer;
        });

        const result = renderProjectTable(table, filtered, {
            page,
            pageSize: 15,
            onDetail: id => {
                window.location.href = `chi-tiet.html?id=${encodeURIComponent(id)}`;
            }
        });

        page = result.currentPage;

        const prev = document.getElementById("prevPage");
        const next = document.getElementById("nextPage");

        prev?.addEventListener("click", () => {
            page--;
            refresh();
        });

        next?.addEventListener("click", () => {
            page++;
            refresh();
        });
    }

    search.addEventListener("input", () => { page = 1; refresh(); });
    category.addEventListener("change", () => { page = 1; refresh(); });
    status.addEventListener("change", () => { page = 1; refresh(); });
    officer.addEventListener("change", () => { page = 1; refresh(); });

    refresh();
}

function initProgress() {
    renderCommonInfo();

    const projects = [...report.projects];

    createRateByProjectChart("rateChart", projects);

    renderPeriodComparison(report);

    const noDisbursement = projects.filter(p => (p.paidTotal || 0) === 0).length;
    const good = projects.filter(p => (p.rateKHV ?? 0) >= 70).length;
    const warning = projects.filter(p => (p.rateKHV ?? 0) >= 40 && (p.rateKHV ?? 0) < 70).length;
    const bad = projects.filter(p => (p.rateKHV ?? 0) > 0 && (p.rateKHV ?? 0) < 40).length;

    setText("countGood", good);
    setText("countWarning", warning);
    setText("countBad", bad);
    setText("countZero", noDisbursement);
}

function initDetail() {
    renderCommonInfo();

    const id = new URLSearchParams(window.location.search).get("id");
    const project = report.projects.find(p => String(p.id) === String(id));

    if (!project) {
        document.getElementById("detailContent").innerHTML =
            `<div class="empty">Không tìm thấy dự án. Hãy quay lại trang danh sách.</div>`;
        return;
    }

    const status = getStatus(project);
    const display = displayProjectAmounts(project);

    // Cắt ngắn tên dự án nếu dài quá 100 ký tự
    setText("detailTitle", truncateString(project.name, 100));
    // Thêm thuộc tính title để khi di chuột vào vẫn xem được full tên
    const titleEl = document.getElementById("detailTitle");
    if (titleEl) titleEl.setAttribute("title", project.name);
    
    setText("detailCode", project.code || "—");
    setText("detailCategory", project.category || "—");

    setText("detailKHV", `${formatDisplayMillion(display.khv)} triệu`);
    setText("detailPaid", `${formatDisplayMillion(display.paid)} triệu`);
    setText("detailRate", formatPercent(display.rate));
    setText("detailRemaining", `${formatDisplayMillion(display.remaining)} triệu`);
    setText("detailPrevious", `${formatMillion(project.paidPrevious)} triệu`);
    setText("detailPeriod", `${formatMillion(project.paidPeriod)} triệu`);
    setText("detailCommitRate", formatPercent(project.rateCommitment ?? 0));
    setText("detailEstimate", `${formatMillion(project.estimateMonth)} triệu`);
    setText("detailOfficer", project.officer || "—");
    setText("detailAccountant", project.accountant || "—");
    setText("detailStatus", status.label);
    setText("detailDocumentStatus",project.documentStatus || "Chưa cập nhật");

    const statusEl = document.getElementById("detailStatus");
    if (statusEl) statusEl.className = `status ${status.key}`;

    setText("detailNote", project.note || "Không có ghi chú.");

    // --- XỬ LÝ BIỂU ĐỒ DIỄN BIẾN KHV ---
    const capitalChart = document.getElementById("capitalPlanChart");
    const capitalEmpty = document.getElementById("capitalPlanEmpty");
    const hasCapitalHistory = Array.isArray(project.capitalPlan) && project.capitalPlan.length > 0;

    if (hasCapitalHistory) {
        if (capitalChart) capitalChart.style.display = "block";
        if (capitalEmpty) capitalEmpty.hidden = true;
        createCapitalPlanChart("capitalPlanChart", project.capitalPlan);
    } else {
        if (capitalChart) capitalChart.style.display = "none";
        if (capitalEmpty) capitalEmpty.hidden = false;
    }
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}
