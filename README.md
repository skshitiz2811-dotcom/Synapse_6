# City 311 Operations Triage Dashboard (PS-06)

An operations triage dashboard built for **PS-06: City 311 Dashboard** to help city operations analysts start their shift, identify where service requests or unresolved backlogs are concentrated, compare boroughs fairly, and trace every insight back to exact request records.

---

## 1. Starter Bugs Fixed
Before adding new workflows, we audited the starter repository and resolved key data and visualization defects:
- **US Date Swap Fix (`counts.js`):** Fixed `MM/DD/YYYY` parsing on `Created Date` (which previously swapped month and day, misplacing August records into December or dropping dates after the 12th).
- **Accurate Closure Timing (`counts.js`):** Stopped treating blank `Closed Date` rows as `0 hours` elapsed time. Unresolved requests are now tracked separately by open age while close-time averages and medians are computed strictly from closed cases.
- **Zero-Baseline Scale (`charts.js`):** Changed the borough horizontal bar chart axis to start at `0` instead of 85% of the minimum value so smaller boroughs are represented fairly.
- **Problem Label Normalization (`counts.js`):** Merged case-variant problem labels (such as `ELEVATOR` and `Elevator`) to prevent split counts.

---

## 2. Key Features Built
- **Morning Shift Triage Brief:** Automatically surfaces two distinct priorities at the start of a shift—the highest-volume recurring hotspot and the agency desk with the oldest unresolved backlog—with one-click **Inspect** actions that filter the request log directly.
- **Open Backlog Aging by Desk:** Stacked horizontal bar view breaking down each agency's unresolved cases into `< 24h`, `1–7 days`, and `7+ days`.
- **Fair Two-Borough Comparison:** Side-by-side comparison of any two boroughs plotted on a shared maximum scale, showing total volume, open backlog percentage, average close time, and top issue.
- **Recurring Multi-Day Issues & Trend Callout:** Highlights borough-problem pairs appearing across multiple days and summarizes the largest day-over-day shift above the daily chart.
- **Ask the Sheet (Local Rule-Based Query Bar):** Lets analysts filter without dropdowns (e.g., `"open HPD in Brooklyn"`, `"oldest Queens"`) using pure deterministic JavaScript—zero external AI APIs.
- **Shift Handoff & CSV Portability:** Supports loading any compatible CSV extract, exporting filtered views to CSV, and copying a formatted **Shift Handoff Summary** with traceable Request IDs.

---

## 3. Tech Stack
- **Frontend:** Semantic HTML5, Responsive CSS3, Vanilla ES Modules JavaScript
- **Charts:** Custom accessible inline SVG visualizations
- **Data Processing:** Client-side CSV parser and aggregation engine (no external backend or AI API dependencies)

---

## 4. Sample Scope & Future Improvements
- **Current Limits:** The bundled sample covers the first 2,000 requests per day across four August dates (`4, 12, 21, 30 Aug 2026`) without street coordinates, and open-case age is calculated relative to the latest timestamp in the loaded file.
- **Next Steps:** Connect directly to the NYC Open Data Socrata 311 API with scheduled refresh, add SLA threshold alerts per agency, and support neighborhood/ZIP-level drilldowns when location columns are present.