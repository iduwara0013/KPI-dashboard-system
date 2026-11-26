# CPSTL Performance Management System — සිංහල කථන සටහන (Updated 41-Slide Presentation Script)

**අදාළ Presentation එක:** `CPSTL Detailed Role-by-Role System Guide.pptx` (**Slides 01 – 41**, Updated `26 November 2026`)
**සාමාන්‍ය කාලය:** විනාඩි 30 – 45 (ප්‍රශ්නෝත්තර සමඟ)

---

## SLIDE 01 — ආරම්භය (Cover Slide)
> ආයුබෝවන්, සුබ දවසක් හැමෝටම.
> අද අපි ඉදිරිපත් කරන්නේ අපේ **CPSTL Performance Management System** එකේ නවතම සංස්කරණය — ඒ කියන්නේ අලුතින් එකතු කළ **Operational / SLA Mode**, **Cross-Department Service Incident Reporting**, **Supervisor Performance Deductions**, **Direct PDF / Image Evidence Uploads**, **Plan Cloning (`2026 → 2027`)**, **Official User Scorecard PDF**, සහ **Department Bulk Summary & Quarterly Appraisal Freeze** සියල්ල ඇතුළත් සම්පූර්ණ පුහුණු මාර්ගෝපදේශයයි.

## SLIDE 02 — පද්ධතියේ ප්‍රධාන භූමිකා හය (Six Roles, One Connected System)
> මේ පද්ධතිය තුළ ප්‍රධාන භූමිකා 6ක් එකිනෙකට සම්බන්ධ වෙලා වැඩ කරනවා:
> 1. **System Administrator** — සේවකයින් (EPF), දෙපාර්තමේන්තු සහ Reporting Tree සකස් කිරීම.
> 2. **Plan Editor** — KPA → KPI → Activity plan සැදීම (`Delivery` හෝ `Operational/SLA`), ඊළඟ වසරට Clone කිරීම සහ Quarterly Freeze.
> 3. **Head of Function (HOF)** — Plan හිමිකරු, KPI/Activity assign කිරීම, Scorecard PDF සහ Bulk Summary Export.
> 4. **Manager** — Whole-activity assignment, Cross-department incidents / SLA deductions සහ 0–100% quality review.
> 5. **Employee** — Operational/SLA වැඩ (100% baseline) හෝ Delivery වැඩ PDF/image proof සමඟ submit කිරීම සහ external outages report කිරීම.
> 6. **Managing Director (MD)** — සම්පූර්ණයෙන්ම **Read-Only** ආයතනික නිරීක්ෂණය, Scorecard PDFs, Bulk Export සහ TV Display.

## SLIDE 03 — ආරම්භයේ සිට අවසානය දක්වා ක්‍රියාවලිය (End-to-End Workflow)
> වම් පැත්තේ පේන්නේ **පහළට Plan සහ Work Assign වෙන ආකාරයයි**. මෙහිදී අනවශ්‍ය ලෙස පහළට sub-task කෑලි කඩන්නේ නැතිව, සම්පූර්ණ KPI හෝ Activity කෙලින්ම වගකිවයුතු අයට ලබා දෙනවා.
> දකුණු පැත්තේ පේන්නේ **ඉහළට Evidence, Incident Protection සහ Quality Score roll up වෙන ආකාරයයි**:
> - **Delivery වැඩ:** PDF/Image proof upload කර submit කළාම Supervisor 0–100% අතර score approve කරනවා.
> - **Operational / SLA වැඩ:** 100% සිට ආරම්භ වී Supervisor deduction එකක් තිබුණොත් පමණක් අඩු වෙනවා.
> - අවසානයේ HOF, User Scorecard PDF, Quarterly Frozen Snapshots සහ MD/TV Display දක්වා දෙවරක් ගණන් නොවී නිවැරදිව roll up වෙනවා.

## SLIDE 04 — Sign-In, මුල් Password වෙනස සහ ආරක්ෂාව
> සෑම පරිශීලකයෙකුටම තමන්ගේ **EPF අංකය** හෝ **Work Email** භාවිතයෙන් ලොග් විය හැකියි. අලුත් ගිණුම්වලට මුල් වතාවේ අනිවාර්ය password change එකක් ලැබෙන අතර, session safety සහ Dark/Light mode පහසුකමත් ඇතුළත්.

---

## SLIDE 05 — MODULE 1: System Administrator
> පළමු මොඩියුලයෙන් බලමු **System Administrator** ආයතනික ව්‍යුහය සකස් කරන ආකාරය.

## SLIDE 06 — Admin · Overview Dashboard
> මෙහිදී සක්‍රීය සේවක සංඛ්‍යාව, දෙපාර්තමේන්තු ගණන, HOFs ගණන සහ අවධානය යොමු කළ යුතු setup checklist එක එක බැල්මෙන් බලන්න පුළුවන්.

## SLIDE 07 — Admin · People Directory & Roles
> `Ctrl+K` හරහා නම හෝ EPF අංකයෙන් ඉක්මනින් සෙවීම, දෙපාර්තමේන්තු කිහිපයකට සේවකයින් සම්බන්ධ කිරීම, roles පාලනය සහ CSV export කළ හැකියි.

## SLIDE 08 — Admin · Overall Company Reporting Map
> සභාපතිතුමා (Chairman), කළමනාකාර අධ්‍යක්ෂතුමා (MD), දෙපාර්තමේන්තු සහ HOFs අතර සම්බන්ධතාවය මෙතැනින් දිස්වෙනවා.

## SLIDE 09 — Admin · Department Reporting Structure
> දෙපාර්තමේන්තුව ඇතුළත HOF → Manager → Sub-Manager → Employee reporting ගස මෙතැනින් සකස් කරනවා. මෙය ඉතා වැදගත් — මොකද **Official Scorecard PDF අත්සන් පෙළ** සහ **Supervisor Deduction බලය** ස්වයංක්‍රීයව තීරණය වෙන්නේ මේ reporting tree එක අනුවයි!

## SLIDE 10 — Admin · System Audit Log
> පරිශීලක වෙනස්කම්, Plan revisions, Supervisor deductions, Partial quality approvals සහ Quarterly Appraisal Freezes සියල්ල මෙම Audit Log එකේ ස්ථිරවම සටහන් වෙනවා.

---

## SLIDE 11 — MODULE 2: Performance Plan Editor
> දෙවන මොඩියුලය — **Performance Plan Editor**. අලුත් **Source Document**, **Operational / SLA Mode**, සහ **Plan Cloning** පහසුකම් මෙතැනින් බලමු.

## SLIDE 12 — Plan Editor · Overview & Scoped Workspace
> Plan Editor ට තමන්ට අවසර ඇති දෙපාර්තමේන්තු වල Plans පාලනය කළ හැකි අතර, **Dept summary & freeze**, Work Assignments, Extra Work, Monthly KPIs සහ Service Incidents වෙත කෙලින්ම පිවිසිය හැකියි.

## SLIDE 13 — Plan Editor · KPIs & Source Document for Evaluation
> සෑම KPA එකක්ම 100% ටත්, KPIs 100% ටත් සමතුලිත වෙනවා. අලුතින් එකතු කළ **Source document for evaluation** කොටුවේ මෙම KPI එක තහවුරු කරන ලේඛන (උදා: *NMS Network Uptime Reports, IT Helpdesk SLA Logs*) සටහන් කළ හැකි අතර, එය Official Scorecard PDF එකේ සහ Monthly KPIs වල කෙලින්ම මුද්‍රණය වෙනවා.

## SLIDE 14 — Plan Editor · Delivery vs Operational / SLA Activity Mode
> මෙය අපේ ප්‍රධානතම අලුත් වෙනස්කමක්. සෑම Activity එකකටම **Execution mode** දෙකක් තෝරන්න පුළුවන්:
> 1. **Delivery / Project (`0% → 100%`):** ව්‍යාපෘති, upgrades සහ reports සඳහා — වැඩේ කරලා proof submit කළාම approve වෙනවා.
> 2. **Operational / SLA (`100% − deductions`):** *Monitor LAN switches, access points and critical network links* වගේ නිතරම දුවන සේවාවන් සඳහා. මෙයට **SLA target (hours)** (උදා: පැය `4`) දැමූ විට, අවුරුද්ද පුරාම ප්‍රශ්නයක් නැතුව වැඩ කළොත් කිසිම බොරු sub-task එකක් නොදා ස්වයංක්‍රීයව **100%** රැඳෙනවා!

## SLIDE 15 — Plan Editor · Clone Plan to Next Year (`2026 → 2027`)
> සෑම අවුරුද්දකම මුල සිට නැවත type කරන්න ඕන නෑ! **Clone to 2027** බොත්තමෙන් 2026 plan එකේ සියලුම KPA, KPI, Source Documents, Operational/SLA modes සහ Sub-activities ටික 2027 නව Draft එකක් ලෙස copy වී due dates ස්වයංක්‍රීයව 2027 ට මාරු වෙනවා.

## SLIDE 16 — How Weights, Operational SLA & Quality Scoring Calculate
> මෙහි Information Systems සැබෑ උදාහරණයෙන් modes දෙකම එකට roll up වෙන හැටි පේනවා:
> - **Mode A (Operational/SLA — 7.0% Plan Weight):** Network Engineer ට assign කළාම 100% සිට පටන් ගන්නවා. Finance router outage එක පැය 8ක් ගිය නිසා (4h SLA breach) IT Supervisor `-15%` deduct කරනවා → **85%** → CIO Plan Credit: `5.95 pts` (Finance team එක protected!).
> - **Mode B (Delivery — 7.0% Plan Weight):** Staff කෙනෙක් PDF proof upload කර submit කරනවා → Supervisor quality බලා **80%** approve කරනවා (හේතුව සමඟ) → CIO Plan Credit: `5.60 pts`.

---

## SLIDE 17 — MODULE 3: Head of Function (HOF)
> තෙවන මොඩියුලය — **Head of Function (HOF)** වැඩකටයුතු සහ Scorecard PDF export.

## SLIDE 18 — HOF · Plan & KPI Assignments
> HOF ට සම්පූර්ණ KPI එකක් හෝ තනි Activity එකක් කෙලින්ම Manager කෙනෙකුට හෝ specialist employee කෙනෙකුට assign කළ හැකියි. Operational activity එකක් assign කළ වහාම 100% confirmed ලෙස ආරම්භ වෙනවා.

## SLIDE 19 — HOF · Department Overview, Exports & Service Incidents
> HOF Overview තිරයේ උඩින්ම **Dept summary & freeze** සහ **Scorecard PDF** බොත්තම් ඇති අතර, sidebar එකෙන් **Service incidents** වෙත කෙලින්ම පිවිසිය හැකියි.

## SLIDE 20 — Official User KPI Scorecard PDF Generator
> අපි CPSTL නිල Balanced Scorecard ආකෘතියටම සෑදූ **Scorecard PDF Generator** එක මෙයයි. Financial, Customer, Internal Processes, Learning & Growth වර්ණ තීරු, `KPA %`, `KPI %`, `Activity %`, `Source Document`, `Achieved %` සහ reporting tree එකෙන් ස්වයංක්‍රීයව හැදෙන **අත්සන් පෙළ (Prepared by → Supervisor → HOF → MD)** සමඟ A4 Landscape PDF එකක් ලෙස save/print කළ හැකියි.

## SLIDE 21 — HOF Responsibilities & Scoring Governance Rules
> මෙම වගුවෙන් Operational 100% baseline, Delivery 0–100% quality approval, Cross-department incident protection සහ Quarterly Freeze පිළිබඳ පැහැදිලි පාලන නීති සාරාංශ කර තිබෙනවා.

---

## SLIDE 22 — MODULE 4: Manager & Supervisor Oversight
> සිව්වන මොඩියුලය — **Managers සහ Supervisors** ගේ අලුත් සරල කළ ක්‍රියාවලිය, Cross-Department Service Incidents සහ Quality Scoring.

## SLIDE 23 — Manager · Whole-Activity Assignment (Streamlined)
> පෙර තිබූ කාලය ගතවන sub-task breakdown buttons දැන් UI එකෙන් ඉවත් කර (comment කර ආරක්ෂිතව තබා) ඇත. Manager ට **Assign activity / keep with me** හරහා සම්පූර්ණ Activity එක තමන් ළඟ තබාගැනීම හෝ සෘජු යටතේ සේවකයෙකුට පැවරීම ඉතා සරලව කළ හැකියි.

## SLIDE 24 — Manager · Full KPI Handoff (Manager-to-Manager)
> අවශ්‍ය අවස්ථාවලදී Senior Manager කෙනෙකුට සම්පූර්ණ Linked KPI එකක් තමන් යටතේ සිටින Sub-Manager කෙනෙකුට (උදා: DM Network → Head of Data Centre) පවරා දිය හැකියි.

## SLIDE 25 — Cross-Department Service Incidents & Deductions
> මෙන්න සැබෑ CPSTL අවස්ථාවක්: **Finance department එකේ router එක වැඩ නැතුව payments නැවතුණා**.
> Card එකේ පැහැදිලිවම පේනවා: **Affected team: Finance (protected) → Responsible dept: Information Systems**, `SLA Breached (8h / 4h)`, සහ `-15% score` deduction! Finance team එකට කිසිම අසාධාරණයක් වෙන්නේ නෑ; වගකීම නිවැරදි IT activity එකට යනවා.

## SLIDE 26 — Reporting an External Service Issue
> ඕනෑම active සේවකයෙකුට (MD හැර) **Report service issue** click කරලා තමන්ගේ team එකට බලපාන වෙනත් දෙපාර්තමේන්තුවක service failure එකක් report කරන්න පුළුවන්. තමන්ගේ block වුණ task එක link කරලා, PDF/screenshot proof attach කළාම වගකිවයුතු team එකට හා HOF ට ක්ෂණිකව notification යනවා.

## SLIDE 27 — Supervisor Performance Deduction & SLA Review
> Incident එක resolve කළාට පස්සේ **වගකිවයුතු දෙපාර්තමේන්තුවේ Supervisor හෝ HOF** පමණයි අවසන් deduction `%` එක තීරණය කරන්නේ (වෙනත් දෙපාර්තමේන්තුවක අයට deduction කරන්න බෑ — system එක 403 block කරනවා). Downtime සහ SLA target අනුව suggested `%` එක පෙන්වන අතර, **අනිවාර්ය audit reason** එකක් සමඟ 0% සිට 100% දක්වා තීරණය කළ හැකියි. Incident එකක් නැතුව වුණත් **Direct supervisor deduction** හරහා operational අඩුපාඩු වලට score අඩු කළ හැකියි.

## SLIDE 28 — Manager · Reviewing Evidence & Partial Quality Scoring
> Delivery වැඩක් සේවකයෙක් submit කළාම, Manager ට upload කළ PDF/image proof බලා:
> - සම්පූර්ණයෙන්ම හොඳ නම් **100%** approve කරන්න,
> - වැඩේ quality මදි නම් **90%, 80%, 75%, 50%** (හෝ ඕනෑම `%` එකක්) අනිවාර්ය reason එකක් සමඟ approve කරන්න, හෝ
> - නැවත හදාගෙන එන්න **Request changes** දෙන්න පුළුවන්.

## SLIDE 29 — Manager · Team Delivery Overview
> Manager Overview තිරයෙන් තමන්ගේ සහ team එකේ confirmed completion %, pending reviews, deadlines සහ TV Display වෙත පහසුවෙන් පිවිසිය හැකියි.

---

## SLIDE 30 — MODULE 5: Employee / Work Owner
> පස්වන මොඩියුලය — **Employee / Work Owner** දෛනික භාවිතය.

## SLIDE 31 — Employee · My Work, Operational SLA & Delivery Cards
> සේවකයාට තමන්ගේ `OPERATIONAL / SLA` වැඩ (100% baseline) සහ `Delivery` වැඩ එකම තැනින් පේනවා. වෙනත් දෙපාර්තමේන්තුවක outage එකකින් task එකක් block වෙලා නම් **"Protected — External service incident reported"** notice එකත් පෙන්වනවා.

## SLIDE 32 — Employee · Updating Reported Progress
> Delivery වැඩක් කරමින් ඉන්න අතරතුර `0–100%` reported progress සහ progress note එක update කර Supervisor දැනුවත් කළ හැකියි.

## SLIDE 33 — Employee · Submitting Work with Direct File Uploads
> දැන් Google Drive link හදාගෙන ඉන්න ඕන නෑ! **Upload evidence files (PDF / Images)** කොටසින් කෙලින්ම **PDF, JPG, PNG, WEBP** ගොනු 5ක් දක්වා (එකක් 10 MB දක්වා) upload කළ හැකියි. ගොනු private storage එකේ ආරක්ෂිතව සුරැකී අවසර ඇති අයට පමණක් download වෙනවා.

---

## SLIDE 34 — Personal Allocations · 100% Personal Share
> පුද්ගලයෙකුට ලැබුණු සියලුම Delivery සහ Operational වගකීම් 100% ට normalize වී සමස්ත Personal Score එක පෙන්වන ආකාරය.

## SLIDE 35 — Monthly KPI Results · Outcomes, Source Docs & Proof Upload
> මාසික KPI අගයන් (උදා: `99.7%` vs `99.5%` target) සටහන් කිරීමේදී plan එකේ ඇති **Source Document for Evaluation** දිස්වෙන අතර, මාසික වාර්තා **PDF / Image** ලෙස කෙලින්ම upload කළ හැකියි.

## SLIDE 36 — Extra Work & Formal Work Change Requests
> වාර්ෂික plan එකට පිටින් එන හදිසි රාජකාරි **Extra Work** ලෙස වෙනම track කරන අතර, අවශ්‍ය නම් පමණක් විධිමත් **Work Change Request** එකක් හරහා replace කළ හැකියි.

## SLIDE 37 — Action-Linked Notifications & Weighted Timeliness
> Assignment, Review, Monthly KPIs, සහ **Cross-department Service Incidents / Deductions** සඳහා ක්ෂණික notification හා දින 3කට පෙර deadline reminders ලැබෙනවා. Timeliness bands (On time 100%, 1–3d late 90%, 4–7d late 75%, >7d late 50%) වෙනම ගණනය වෙනවා.

## SLIDE 38 — Department Bulk Summary Export & Quarterly Appraisal Freeze
> HR ඇගයීම් කාලයේදී ඉතාම ප්‍රයෝජනවත් පහසුකම මෙයයි:
> - දෙපාර්තමේන්තුවේ සියලුම සේවකයින්ගේ EPF, නම, Confirmed %, Timeliness %, Deductions සහ Monthly KPIs එකම වගුවකින් බලා **Excel (CSV)** හෝ **A4 Landscape PDF** (HOF + MD අත්සන් කොටු සහිතව) export කළ හැකියි.
> - **Quarterly Appraisal Freeze:** `Q1, Q2, Mid-Year, Q3, Q4, Year-End` ලෙස scores ස්ථිරවම lock (Freeze) කළ හැකියි. පසුව scores වෙනස් වුණත් 🔒 Frozen Snapshot එක වෙනස් නොවී ආරක්ෂිතව පවතිනවා.

## SLIDE 39 — Managing Director · Read-Only Executive Dashboard
> MD තුමාට ආයතනයේ සෑම දෙපාර්තමේන්තුවකම delivery තත්ත්වය, **Service Incidents**, **Scorecard PDFs**, සහ **Dept summary export** (Live + Frozen snapshots) සම්පූර්ණයෙන්ම Read-Only ආරක්ෂාව යටතේ නිරීක්ෂණය කළ හැකියි.

## SLIDE 40 — TV Display · Live Shared Performance Monitor
> MD, HOF සහ Manager කාර්යාලවල විශාල තිරයක ප්‍රදර්ශනය කළ හැකි, තත්පර 30කට වරක් ස්වයංක්‍රීයව update වන Live Wallboard තිරය.

## SLIDE 41 — Quick Reference Cheat-Sheet & Five Golden Rules
> අවසන් සාරාංශය ලෙස අපේ අලුත් පද්ධතියේ **රන් නීති 5** මතක තබා ගනිමු:
> 1. **100% Weight Rule** — KPA, KPI සහ Activity සෑම මට්ටමක්ම 100% ට සමතුලිතයි.
> 2. **Two Execution Modes** — Delivery (`0→100%`) සහ Operational/SLA (`100% − deductions`).
> 3. **Fair Incident Shield** — බාහිර outage වලදී affected dept එක ආරක්ෂා වී, වගකිවයුතු Supervisor පමණක් deduction තීරණය කරනවා.
> 4. **Audited Quality** — 100% ට අඩු approvals සහ deductions සියල්ලටම අනිවාර්ය හේතු සටහන් වෙනවා.
> 5. **Immutable Freezes** — Q1–Q4 Appraisal Snapshots HR review සඳහා ස්ථිරවම lock වෙනවා.
>
> ස්තූතියි! ඔබට කිසියම් ප්‍රශ්නයක් ඇත්නම් දැන් විමසන්න.
