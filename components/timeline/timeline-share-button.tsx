"use client";

import { DownloadIcon } from "@/components/ui/icons";
import { useCourses } from "@/lib/courses-store";
import {
  getCourseScheduleDates,
  parseCourseDateFields,
  parseCourseDateSessions,
} from "@/lib/courses";
import {
  useSportsEvents,
  TIMELINE_SLOTS,
  getEventYear,
  getFiscalQuarter,
  yearMonthToSlotIndex,
  dateToTimelinePercent,
} from "@/lib/sports-events-store";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function computeDateRangePercent(dateText: string, minWidth: number) {
  const f = parseCourseDateFields(dateText);
  const startYear = f.startMonth > f.endMonth ? f.yearBE - 1 : f.yearBE;
  const rawLeft = dateToTimelinePercent(f.startDay, f.startMonth + 1, startYear);
  const rawRight = dateToTimelinePercent(
    f.endDay + 1,
    f.endMonth + 1,
    f.yearBE
  );
  const width = Math.max(
    minWidth,
    Math.round((rawRight - rawLeft) * 100) / 100
  );
  const left = Math.max(0, Math.min(100 - width, Math.round(rawLeft * 100) / 100));
  const right = Math.min(100, Math.round((left + width) * 100) / 100);
  return { left, width, right };
}

export function TimelineExportButtons() {
  const { courses } = useCourses();
  const { events } = useSportsEvents();
  const activeCourses = courses.filter((c) => !c.isHistorical);

  // 1. Export as Official Printable PDF (A4 Landscape with Live Data across 16 months)
  const handleDownloadPdf = () => {
    const printWin = window.open("", "_blank", "width=1240,height=860");
    if (!printWin) {
      alert("กรุณาอนุญาตให้เปิดหน้าต่างป๊อปอัป (Pop-up) เพื่อสร้างไฟล์ PDF");
      return;
    }

    const sortedCourses = [...activeCourses].sort((a, b) => {
      const sa = parseCourseDateSessions(a.date)[0];
      const sb = parseCourseDateSessions(b.date)[0];
      const saYear = sa && sa.startMonth > sa.endMonth ? sa.yearBE - 1 : sa?.yearBE;
      const sbYear = sb && sb.startMonth > sb.endMonth ? sb.yearBE - 1 : sb?.yearBE;
      const la = sa
        ? dateToTimelinePercent(sa.startDay, sa.startMonth + 1, saYear)
        : 0;
      const lb = sb
        ? dateToTimelinePercent(sb.startDay, sb.startMonth + 1, sbYear)
        : 0;
      return la - lb;
    });

    const sortedEvents = [...events].sort((a, b) => a.left - b.left);

    const grid16Html = TIMELINE_SLOTS.map(
      (s) =>
        `<span class="m-col ${
          s.index === 11
            ? "fy-end"
            : s.index % 3 === 2 && s.index < 11
            ? "q-end"
            : ""
        } ${
          s.isPostFiscal ? "post-fy" : ""
        }"><i></i><i></i><i></i><i></i></span>`
    ).join("");

    const courseRowsHtml = sortedCourses
      .map((course, idx) => {
        const sched = getCourseScheduleDates(course, activeCourses);
        const sessions = parseCourseDateSessions(course.date);
        const first = sessions[0];
        const firstStartYear = first
          ? first.startMonth > first.endMonth
            ? first.yearBE - 1
            : first.yearBE
          : 2570;
        const firstSlotIdx = first
          ? yearMonthToSlotIndex(first.startMonth + 1, firstStartYear)
          : 4;
        const quarterLabel =
          TIMELINE_SLOTS[firstSlotIdx]?.quarterLabel ?? "ไตรมาส 2";

        const totalDays = sessions.reduce((acc, s) => {
          const endYearCE = s.yearBE - 543;
          const startYearCE =
            s.startMonth > s.endMonth ? endYearCE - 1 : endYearCE;
          const start = new Date(startYearCE, s.startMonth, s.startDay);
          const end = new Date(endYearCE, s.endMonth, s.endDay);
          const diff =
            Math.round(
              (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)
            ) + 1;
          return acc + Math.max(1, diff);
        }, 0);

        const lastSession = sessions[sessions.length - 1] ?? first;
        const startPct = first
          ? dateToTimelinePercent(
              first.startDay,
              first.startMonth + 1,
              firstStartYear
            )
          : 25;
        const endPct = lastSession
          ? dateToTimelinePercent(
              lastSession.endDay + 1,
              lastSession.endMonth + 1,
              lastSession.yearBE
            )
          : 50;

        const regBar = computeDateRangePercent(sched.registrationDate, 1.8);
        const resBar = computeDateRangePercent(sched.resultDate, 0.95);
        const shortResultDate = sched.resultDate.replace(/\s*25\d{2}$/, "");
        const resLabelStyle =
          resBar.right > 84
            ? `right:${(100 - resBar.left + 0.45).toFixed(2)}%`
            : `left:${(resBar.right + 0.45).toFixed(2)}%`;

        const regBarHtml = `<div style="position:absolute;top:4px;left:${regBar.left.toFixed(
          2
        )}%;width:${regBar.width.toFixed(
          2
        )}%;height:14px;background:#1869bc;color:#fff;border-radius:3px;border:1px solid #fff;font-size:7.5px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 3px;overflow:hidden;white-space:nowrap;z-index:2;">${
          regBar.width >= 3.5 ? "📥 รับสมัคร" : "📥"
        }</div>`;

        const resMarkerHtml = `<div style="position:absolute;top:4px;left:${resBar.left.toFixed(
          2
        )}%;width:${resBar.width.toFixed(
          2
        )}%;min-width:12px;height:14px;background:#c4080f;color:#fff;border-radius:3px;border:1px solid #fff;font-size:7.5px;font-weight:700;display:flex;align-items:center;justify-content:center;z-index:3;">📣</div>
        <div class="outside-label result-label" style="${resLabelStyle}">ประกาศผล ${escapeHtml(
          shortResultDate
        )}</div>`;

        const railHtml =
          sessions.length > 1
            ? `<div style="position:absolute;bottom:8px;left:${startPct.toFixed(
                2
              )}%;width:${Math.max(0.8, endPct - startPct).toFixed(
                2
              )}%;height:6px;background:#bbf7d0;border:1px solid #16a34a;border-radius:2px;z-index:1;"></div>`
            : "";

        const barsHtml = sessions
          .map((s) => {
            const sStartYear = s.startMonth > s.endMonth ? s.yearBE - 1 : s.yearBE;
            const left = dateToTimelinePercent(
              s.startDay,
              s.startMonth + 1,
              sStartYear
            );
            const right = dateToTimelinePercent(
              s.endDay + 1,
              s.endMonth + 1,
              s.yearBE
            );
            const width = Math.max(0.55, right - left);
            return `<div style="position:absolute;bottom:4px;left:${left.toFixed(
              2
            )}%;width:${width.toFixed(
              2
            )}%;height:14px;background:#16803c;border-radius:3px;border:1px solid #fff;z-index:2;"></div>`;
          })
          .join("");

        const labelStyle =
          endPct > 68
            ? `right:${(100 - startPct + 0.55).toFixed(2)}%`
            : `left:${(endPct + 0.55).toFixed(2)}%`;

        return `
          <tr>
            <td class="item-cell">
              <div class="badge-row">
                <span class="badge-course">หลักสูตรที่ ${idx + 1}</span>
                <span class="badge-q">${escapeHtml(quarterLabel)}</span>
                <span class="days-text">${
                  sessions.length > 1
                    ? `${sessions.length} ช่วง · รวม ${totalDays} วัน`
                    : `รวม ${totalDays} วัน`
                }</span>
              </div>
              <div class="item-title">${escapeHtml(course.title)}</div>
              <div class="item-sub" style="color:#1869bc;font-weight:600;">📥 รับสมัคร: ${escapeHtml(
                sched.registrationDate
              )} • <span style="color:#c4080f;">📣 ประกาศผล: ${escapeHtml(
          sched.resultDate
        )}</span></div>
              <div class="item-sub">🎓 อบรม: ${escapeHtml(course.date)} • 📍 ${escapeHtml(
          course.location
        )} • 👥 ${escapeHtml(
          course.seats.replace(/^จำนวนที่นั่ง\s*/, "")
        )}</div>
            </td>
            <td colspan="16" class="track-cell course-track">
              <div class="track-wrap course-track">
                <div class="grid-16">
                  ${grid16Html}
                </div>
                ${regBarHtml}
                ${resMarkerHtml}
                ${railHtml}
                ${barsHtml}
                <div class="outside-label course-label" style="${labelStyle}">
                  ${escapeHtml(course.date.replace(/\s*25\d{2}$/, ""))} (${totalDays} วัน)
                </div>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    const eventRowsHtml = sortedEvents
      .map((evt) => {
        const yr = getEventYear(evt);
        const slotIdx = yearMonthToSlotIndex(evt.startMonth, yr);
        const quarterLabel =
          TIMELINE_SLOTS[slotIdx]?.quarterLabel ?? `ปี ${yr}`;
        const endPct = evt.left + evt.width;
        const labelStyle =
          endPct > 66
            ? `right:${(100 - evt.left + 0.55).toFixed(2)}%`
            : `left:${(endPct + 0.55).toFixed(2)}%`;

        return `
          <tr class="event-row">
            <td class="item-cell">
              <div class="badge-row">
                <span class="badge-event">🏆 ${escapeHtml(evt.categoryLabel)}</span>
                <span class="badge-q">${escapeHtml(quarterLabel)}</span>
              </div>
              <div class="item-title">${escapeHtml(evt.title)}</div>
              <div class="item-sub">📅 ${escapeHtml(evt.dateRange)} • 📍 ${escapeHtml(
          evt.location
        )}</div>
            </td>
            <td colspan="16" class="track-cell event-track">
              <div class="track-wrap event-track">
                <div class="grid-16">
                  ${grid16Html}
                </div>
                <div style="position:absolute;top:50%;transform:translateY(-50%);left:${evt.left.toFixed(
                  2
                )}%;width:${evt.width.toFixed(
          2
        )}%;height:14px;background:#6d28d9;border-radius:3px;border:1px solid #fff;z-index:2;"></div>
                <div class="outside-label event-label" style="${labelStyle}">
                  🏆 ${escapeHtml(evt.dateRange)} • ${escapeHtml(evt.location)}
                </div>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>ปฏิทินแผนการฝึกอบรมและการแข่งขันกีฬา กกท. (ปีงบประมาณ พ.ศ. 2570)</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
  <style>
    @page { size: A4 landscape; margin: 6mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      font-family: 'Sarabun', sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 8px 10px;
      background: #fff;
    }
    .print-actions {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 6px;
    }
    .btn-print {
      background: #16265E;
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 6px 12px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    @media print {
      .print-actions { display: none !important; }
      body { padding: 0; }
    }
    .top-bar {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 10px;
      border-bottom: 2px solid #16265E;
      padding-bottom: 5px;
      margin-bottom: 6px;
    }
    .top-bar h1 {
      font-size: 14.5px;
      line-height: 1.2;
      margin: 0;
      color: #16265E;
    }
    .top-bar p {
      font-size: 9.5px;
      margin: 1px 0 0;
      color: #475569;
    }
    .legend {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 8.5px;
      font-weight: 600;
      color: #334155;
      flex-shrink: 0;
    }
    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
    .swatch {
      width: 10px;
      height: 8px;
      border-radius: 2px;
      display: inline-block;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th, td {
      border: 1px solid #cbd5e1;
    }
    .q-header th {
      background: #16265E;
      color: #fff;
      font-size: 9.5px;
      padding: 3.5px 2px;
    }
    .q-header th.post-q {
      background: #4c1d95;
    }
    .m-header th {
      background: #f1f5f9;
      color: #334155;
      font-size: 8.5px;
      padding: 2.5px 1px;
      text-align: center;
    }
    .m-header th.post-m {
      background: #f5f3ff;
      color: #5b21b6;
    }
    .sec-course th {
      background: #f0fdf4;
      color: #166534;
      font-size: 9.5px;
      text-align: left;
      padding: 3px 6px;
    }
    .sec-event th {
      background: #f5f3ff;
      color: #6d28d9;
      font-size: 9.5px;
      text-align: left;
      padding: 3px 6px;
    }
    .item-cell {
      padding: 3px 6px;
      vertical-align: middle;
    }
    .badge-row {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-bottom: 1px;
    }
    .badge-course {
      background: #16265E;
      color: #fff;
      font-size: 7.5px;
      font-weight: 700;
      padding: 0.5px 4px;
      border-radius: 3px;
    }
    .badge-event {
      background: #ede9fe;
      color: #6d28d9;
      font-size: 7.5px;
      font-weight: 700;
      padding: 0.5px 4px;
      border-radius: 3px;
    }
    .badge-q {
      background: #e2e8f0;
      color: #334155;
      font-size: 7.5px;
      font-weight: 700;
      padding: 0.5px 4px;
      border-radius: 3px;
    }
    .days-text {
      font-size: 7.5px;
      font-weight: 700;
      color: #15803d;
    }
    .item-title {
      font-size: 9.5px;
      font-weight: 700;
      line-height: 1.15;
      color: #0f172a;
    }
    .item-sub {
      font-size: 8px;
      line-height: 1.15;
      color: #475569;
      margin-top: 1px;
    }
    .track-cell {
      padding: 0;
      position: relative;
    }
    .track-cell.course-track,
    .track-wrap.course-track {
      height: 40px;
    }
    .track-cell.event-track,
    .track-wrap.event-track {
      height: 30px;
    }
    .track-wrap {
      position: relative;
      width: 100%;
      overflow: hidden;
    }
    .grid-16 {
      position: absolute;
      inset: 0;
      display: grid;
      grid-template-columns: repeat(16, 1fr);
    }
    .grid-16 span.m-col {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      border-right: 1px solid #cbd5e1;
    }
    .grid-16 span.m-col i {
      border-right: 1px dashed rgba(203, 213, 225, 0.55);
    }
    .grid-16 span.m-col i:last-child {
      border-right: none;
    }
    .grid-16 span.q-end {
      border-right: 1px solid #94a3b8;
    }
    .grid-16 span.fy-end {
      border-right: 2px solid #f59e0b;
    }
    .grid-16 span.post-fy {
      background: #faf5ff;
    }
    .outside-label {
      position: absolute;
      white-space: nowrap;
      font-size: 8px;
      font-weight: 700;
      padding: 0 4px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      border-radius: 3px;
      z-index: 4;
    }
    .result-label {
      top: 4px;
      font-size: 7.5px;
      background: #fef2f2;
      color: #b91c1c;
      border: 1px solid #fecaca;
    }
    .course-label {
      bottom: 4px;
      background: #f0fdf4;
      color: #166534;
      border: 1px solid #bbf7d0;
    }
    .event-label {
      top: 50%;
      transform: translateY(-50%);
      background: #f5f3ff;
      color: #5b21b6;
      border: 1px solid #ddd6fe;
    }
  </style>
</head>
<body>
  <div id="a4-measure" style="position:fixed;visibility:hidden;height:194mm;width:1px;pointer-events:none;"></div>
  <div class="print-actions">
    <button class="btn-print" onclick="fitToOnePage(); window.print();">🖨️ พิมพ์ / บันทึกเป็นไฟล์ PDF (1 หน้า A4)</button>
  </div>

  <div id="print-sheet">
    <div class="top-bar">
      <div>
        <h1>Timeline แผนกำหนดการฝึกอบรมและปฏิทินการแข่งขันกีฬา</h1>
        <p>กองพัฒนาบุคลากรกีฬา ฝ่ายพัฒนากีฬาเป็นเลิศ การกีฬาแห่งประเทศไทย · ปีงบประมาณ พ.ศ. 2570 (ต.ค. 2569 – ก.ย. 2570) และช่วงต่อเนื่อง (ต.ค. 2570 – ม.ค. 2571) • ข้อมูล ณ วันที่ ${new Date().toLocaleDateString(
          "th-TH"
        )}</p>
      </div>
      <div class="legend">
        <span class="legend-item"><span class="swatch" style="background:#1869bc;"></span>เปิดรับสมัคร</span>
        <span class="legend-item"><span class="swatch" style="background:#c4080f;"></span>ประกาศผล</span>
        <span class="legend-item"><span class="swatch" style="background:#16803c;"></span>จัดฝึกอบรม</span>
        <span class="legend-item"><span class="swatch" style="background:#6d28d9;"></span>การแข่งขันกีฬาสำคัญ</span>
      </div>
    </div>

    <table>
      <colgroup>
        <col style="width: 28%" />
        ${TIMELINE_SLOTS.map(() => `<col style="width: 4.5%" />`).join("")}
      </colgroup>
      <thead>
        <tr class="q-header">
          <th rowspan="2" style="text-align:left;padding-left:6px;">หลักสูตร / รายการแข่งขันกีฬา</th>
          <th colspan="3">ไตรมาส 1 (ต.ค. – ธ.ค. 69)</th>
          <th colspan="3">ไตรมาส 2 (ม.ค. – มี.ค. 70)</th>
          <th colspan="3">ไตรมาส 3 (เม.ย. – มิ.ย. 70)</th>
          <th colspan="3">ไตรมาส 4 (ก.ค. – ก.ย. 70)</th>
          <th colspan="4" class="post-q">หลังปีงบฯ (ต.ค. 70 – ม.ค. 71)</th>
        </tr>
        <tr class="m-header">
          ${TIMELINE_SLOTS.map(
            (s) =>
              `<th class="${s.isPostFiscal ? "post-m" : ""}">${s.shortLabel}</th>`
          ).join("")}
        </tr>
      </thead>
      <tbody>
        <tr class="sec-course">
          <th colspan="17">🎓 แผนกำหนดการฝึกอบรม (${activeCourses.length} หลักสูตร)</th>
        </tr>
        ${courseRowsHtml}
        <tr class="sec-event">
          <th colspan="17">🏆 ปฏิทินการแข่งขันกีฬาสำคัญ (${events.length} รายการ)</th>
        </tr>
        ${eventRowsHtml}
      </tbody>
    </table>
  </div>

  <script>
    function fitToOnePage() {
      var sheet = document.getElementById('print-sheet');
      var measure = document.getElementById('a4-measure');
      if (!sheet || !measure) return;
      sheet.style.zoom = '1';
      var maxH = measure.getBoundingClientRect().height;
      var sheetH = sheet.scrollHeight;
      if (maxH > 0 && sheetH > maxH) {
        var scale = Math.max(0.55, Math.floor((maxH / sheetH) * 1000) / 1000);
        sheet.style.zoom = String(scale);
      }
    }
    window.addEventListener('beforeprint', fitToOnePage);
    window.addEventListener('resize', fitToOnePage);
    window.onload = function() {
      var done = false;
      function runPrint() {
        if (done) return;
        done = true;
        fitToOnePage();
        setTimeout(function() { fitToOnePage(); window.print(); }, 250);
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(runPrint);
        setTimeout(runPrint, 900);
      } else {
        setTimeout(runPrint, 350);
      }
    };
  </script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  // 2. Export as Excel-compatible CSV (UTF-8 BOM)
  const handleDownloadCsv = () => {
    const headers = [
      "ประเภท",
      "ไตรมาส (ปีงบประมาณ)",
      "ปี พ.ศ.",
      "หมวดหมู่ / ชื่อย่อ",
      "ชื่อหลักสูตร / รายการแข่งขัน",
      "ช่วงวันเปิดรับสมัคร",
      "วันประกาศผล",
      "ช่วงวันจัดอบรม / แข่งขัน",
      "สถานที่ / รายละเอียด",
    ];

    const rows: string[][] = [];

    activeCourses.forEach((c) => {
      const sched = getCourseScheduleDates(c);
      const sessions = parseCourseDateSessions(c.date);
      const first = sessions[0];
      const q = first ? getFiscalQuarter(first.startMonth + 1) : 2;
      const yr = first?.yearBE ?? 2570;
      rows.push([
        "หลักสูตรอบรม",
        `ไตรมาส ${q}`,
        String(yr),
        c.shortTitle || "-",
        c.title,
        sched.registrationDate,
        sched.resultDate,
        c.date,
        `${c.location} (${c.seats})`,
      ]);
    });

    events.forEach((e) => {
      const yr = getEventYear(e);
      const slotIdx = yearMonthToSlotIndex(e.startMonth, yr);
      const qLabel = TIMELINE_SLOTS[slotIdx]?.quarterLabel ?? `ไตรมาส ${getFiscalQuarter(e.startMonth)}`;
      rows.push([
        "การแข่งขันกีฬา",
        qLabel,
        String(yr),
        e.categoryLabel,
        e.title,
        "-",
        "-",
        e.dateRange,
        e.location,
      ]);
    });

    const csvContent =
      "\uFEFF" +
      [headers, ...rows]
        .map((r) =>
          r.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")
        )
        .join("\r\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "timeline-sat-2570.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={handleDownloadPdf}
        className="flex h-[28px] w-full items-center justify-center gap-1.5 rounded-[5px] bg-[#122b5c] text-[10.5px] font-semibold text-white transition-colors hover:bg-[#0d2149] xl:h-[clamp(30px,2.2vw,36px)] xl:text-[clamp(11.5px,0.8vw,13px)]"
      >
        <DownloadIcon className="h-[1.2em] w-[1.2em] shrink-0" />
        ดาวน์โหลดปฏิทินอบรมทั้งหมด (PDF)
      </button>

      <button
        type="button"
        onClick={handleDownloadCsv}
        className="flex h-[28px] w-full items-center justify-center gap-1.5 rounded-[5px] border border-[#d5dbe0] bg-[#eef2f5] text-[10.5px] font-medium text-[#374151] transition-colors hover:bg-[#e3e9ed] xl:h-[clamp(30px,2.2vw,36px)] xl:text-[clamp(11.5px,0.8vw,13px)]"
      >
        <DownloadIcon className="h-[1.2em] w-[1.2em] shrink-0" />
        ดาวน์โหลดตารางข้อมูล (Excel / CSV)
      </button>
    </div>
  );
}

export function TimelineShareButton() {
  return <TimelineExportButtons />;
}
