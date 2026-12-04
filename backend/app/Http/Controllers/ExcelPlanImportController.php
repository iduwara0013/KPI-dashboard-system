<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequirePlanningAccess;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use SimpleXMLElement;
use ZipArchive;

class ExcelPlanImportController extends Controller
{
    private const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

    private const YEAR = 2026;

    public function options(Request $request): JsonResponse
    {
        abort_unless(RequirePlanningAccess::canEdit($request->user()), 403);
        $input = $request->validate(['department_id' => ['nullable', 'integer', 'min:1']]);
        if (isset($input['department_id'])) {
            abort_unless(RequirePlanningAccess::departmentIds($request->user())->contains((int) $input['department_id']), 403);

            return response()->json([
                'employees' => $this->departmentEmployees((int) $input['department_id'])->orderBy('u.name')->orderBy('u.id')
                    ->get()->map(fn (object $person): array => [
                        'id' => (int) $person->id,
                        'name' => $person->name,
                        'employee_number' => $person->employee_number,
                        'designation' => $person->designation,
                        'responsibility' => $person->responsibility,
                        'responsibility_title' => $person->responsibility_title,
                        'import_block_reason' => $this->importBlockReason($person),
                    ]),
            ]);
        }

        return response()->json([
            'years' => [self::YEAR],
            'departments' => DB::table('departments')->whereIn('id', RequirePlanningAccess::departmentIds($request->user()))->where('is_active', true)->orderBy('name')->get(['id', 'name']),
        ]);
    }

    public function import(Request $request, PerformancePlanController $plans): JsonResponse
    {
        abort_unless(RequirePlanningAccess::canEdit($request->user()), 403);
        $input = $request->validate([
            'workbook' => ['required', 'file', 'max:5120', 'extensions:xlsx'],
            'sheet' => ['nullable', 'string', 'max:31'],
            'year' => ['required', 'integer', 'in:'.self::YEAR],
            'department_id' => ['required', 'integer', 'min:1'],
            'owner_id' => ['required', 'integer', 'min:1'],
            'save' => ['nullable', 'in:1'],
        ]);
        $departmentId = (int) $input['department_id'];
        abort_unless(RequirePlanningAccess::departmentIds($request->user())->contains($departmentId), 403);
        $employee = $this->departmentEmployees($departmentId)->where('u.id', $input['owner_id'])->first();
        if (! $employee) {
            $this->invalid('Choose a person assigned to the selected department.');
        }
        $blockReason = $this->importBlockReason($employee);
        if ($blockReason !== null) {
            $this->invalid($blockReason);
        }
        $file = $request->file('workbook');
        $zip = new ZipArchive;
        if ($zip->open($file->getPathname(), ZipArchive::RDONLY) !== true) {
            $this->invalid('Select a readable Excel .xlsx workbook.');
        }
        try {
            $sheets = $this->sheets($zip);
            if (! isset($input['sheet']) && ! isset($input['save'])) {
                return response()->json(['sheets' => array_keys($sheets)]);
            }
            $sheet = $input['sheet'] ?? '';
            if (! isset($sheets[$sheet])) {
                $this->invalid('Choose a visible worksheet from this workbook.');
            }
            $preview = $this->preview($zip, $sheets[$sheet], (int) $input['year'], (string) $employee->employee_number);
        } finally {
            $zip->close();
        }

        $epfMatches = $preview['epf'] === $employee->employee_number
            || ($preview['epf_optional'] && $preview['epf'] === '');
        if ($preview['year'] !== (int) $input['year'] || ! $epfMatches) {
            $this->invalid('The worksheet year and EPF must match the selected year and employee.');
        }
        $resolvedEpf = $preview['epf'] !== '' ? $preview['epf'] : (string) $employee->employee_number;
        $preview['epf'] = $resolvedEpf;

        $existingPlan = DB::table('performance_plans')->where('owner_id', $employee->id)
            ->where('year', $preview['year'])->first(['id', 'code', 'title']);

        if (! isset($input['save'])) {
            return response()->json([...$preview, 'employee' => [
                'id' => (int) $employee->id, 'name' => $employee->name,
                'employee_number' => $employee->employee_number, 'designation' => $employee->designation,
            ], 'existing_plan' => $existingPlan]);
        }

        if ($existingPlan) {
            $this->invalid('A plan already exists for this employee and year. Open it from Performance Plans.');
        }

        $format = $preview['format'] ?? 'pilot_bi';

        return $plans->createDraft($request, [
            'owner_id' => (int) $employee->id,
            'code' => 'EXCEL-'.$preview['year'].'-'.$employee->id,
            'title' => mb_substr($preview['year'].' KPI plan — '.$employee->name, 0, 180),
            'year' => $preview['year'],
            'kpas' => array_map(fn (array $row): array => $this->toKpa($row, $departmentId, $format), $preview['rows']),
        ], [
            'filename' => mb_substr($file->getClientOriginalName(), 0, 200),
            'sheet' => $sheet,
            'format' => $format,
            'sha256' => hash_file('sha256', $file->getPathname()),
        ]);
    }

    private function departmentEmployees(int $departmentId): Builder
    {
        return DB::table('users as u')->join('department_memberships as m', 'm.user_id', '=', 'u.id')
            ->join('departments as d', 'd.id', '=', 'm.department_id')
            ->where('m.department_id', $departmentId)->where('d.is_active', true)->where('u.system_role', 'member')
            ->select('u.id', 'u.name', 'u.employee_number', 'u.designation', 'u.is_active', 'u.system_role',
                'm.responsibility', 'm.responsibility_title');
    }

    private function importBlockReason(object $person): ?string
    {
        if (! $person->is_active) {
            return 'Inactive account';
        }
        if ($person->system_role !== 'member' || ! in_array($person->responsibility, ['hof', 'manager', 'employee'], true)) {
            return 'Team member access required';
        }
        if ($person->employee_number === null || trim($person->employee_number) === '') {
            return 'EPF number missing';
        }

        return null;
    }

    private function sheets(ZipArchive $zip): array
    {
        $paths = [];
        foreach ($this->xml($zip, 'xl/_rels/workbook.xml.rels')->children() as $relationship) {
            if ((string) $relationship['Type'] === self::RELATIONSHIPS.'/worksheet' && (string) $relationship['TargetMode'] !== 'External') {
                $target = (string) $relationship['Target'];
                $path = str_starts_with($target, '/') ? substr($target, 1) : 'xl/'.$target;
                if (preg_match('~^xl/worksheets/[^/]+\.xml$~D', $path)) {
                    $paths[(string) $relationship['Id']] = $path;
                }
            }
        }
        $sheets = [];
        foreach ($this->xml($zip, 'xl/workbook.xml')->sheets->sheet as $sheet) {
            $id = (string) $sheet->attributes(self::RELATIONSHIPS)['id'];
            if (isset($paths[$id]) && in_array((string) $sheet['state'], ['', 'visible'], true)) {
                $sheets[(string) $sheet['name']] = $paths[$id];
            }
        }
        if ($sheets === []) {
            $this->invalid('The workbook does not contain any visible worksheets.');
        }

        return $sheets;
    }

    private function preview(ZipArchive $zip, string $path, int $expectedYear, string $expectedEpf): array
    {
        $strings = [];
        if ($zip->locateName('xl/sharedStrings.xml') !== false) {
            foreach ($this->xml($zip, 'xl/sharedStrings.xml')->si as $entry) {
                $strings[] = $this->cellText($entry);
            }
        }
        $styles = $this->percentageStyles($zip);
        $cells = [];
        $maxRow = 0;
        foreach ($this->xml($zip, $path)->sheetData->row as $row) {
            foreach ($row->c as $cell) {
                $address = (string) $cell['r'];
                if (! preg_match('/^([A-J])([1-9]|[1-9][0-9]+)$/D', $address, $m)) {
                    continue;
                }
                $rowNum = (int) $m[2];
                if ($rowNum > 300) {
                    continue;
                }
                if ($rowNum > $maxRow) {
                    $maxRow = $rowNum;
                }
                $value = match ((string) $cell['t']) {
                    's' => $strings[(int) $cell->v] ?? '',
                    'inlineStr' => $this->cellText($cell->is),
                    default => (string) $cell->v,
                };
                $cells[$address] = [
                    'text' => trim($value),
                    'percent' => isset($styles[(int) $cell['s']]),
                    'numeric' => in_array((string) $cell['t'], ['', 'n'], true),
                    'formula' => isset($cell->f),
                    'error' => (string) $cell['t'] === 'e',
                ];
            }
        }

        $text = fn (string $address): string => $cells[$address]['text'] ?? '';

        // Format A: Original pilot B–I layout (keep exact backward-compatible behavior)
        if (preg_match('/\b2026\b/', $text('B3'))
            && $text('F4') === 'Target for 2026'
            && strcasecmp($text('D2'), 'EPF') === 0
            && strcasecmp($text('I4'), 'KPI Measures') === 0) {
            return $this->parsePilotFormat($cells, $text);
        }

        // Formats B / C / D: Multi-format CPSTL auto-detection (B-I Source Document, A-H Network/Tech, Sinhala B/C-grade)
        $detected = $this->detectCpstlLayout($cells, $text, $maxRow);
        if ($detected === null) {
            $this->invalid('Use a supported 2026 CPSTL KPI worksheet (B–I, A–H, or Sinhala scorecard table).');
        }

        return $this->parseFlexibleCpstlFormat($cells, $text, $maxRow, $detected, $expectedYear, $expectedEpf);
    }

    private function parsePilotFormat(array $cells, callable $text): array
    {
        if (! preg_match('/^([0-9]+)(?:\s|$)/u', $text('E2'), $epf)) {
            $this->invalid('Enter the employee EPF at the start of cell E2.');
        }

        $rows = [];
        $references = [];
        $total = 0;
        foreach ($cells as $address => $cell) {
            if (! preg_match('/^([CD])(\d+)$/D', $address, $match) || (int) $match[2] < 5 || $cell['text'] === '') {
                continue;
            }
            $line = (int) $match[2];
            if ($match[1] === 'C') {
                if ($text('D'.$line) === '' && ($text('G'.$line) !== '' || $text('H'.$line) !== '' || $text('I'.$line) !== '')) {
                    $this->invalid("Enter the KPI reference in cell D{$line}.");
                }

                continue;
            }
            $reference = $cell['text'];
            if (! ctype_digit($reference) || isset($references[(int) $reference]) || count($rows) >= 20) {
                $this->invalid("Row {$line} needs a unique numeric KPI reference. The pilot supports up to 20 KPI rows.");
            }
            $references[(int) $reference] = true;
            foreach (range('B', 'I') as $column) {
                $source = $cells[$column.$line] ?? null;
                if (! $source || $source['text'] === '' || $source['formula'] || $source['error']) {
                    $this->invalid("Cell {$column}{$line} needs a source value.");
                }
            }
            $weight = $text('I'.$line);
            if (! $cells['I'.$line]['numeric'] || ! is_numeric($weight) || (float) $weight < 0 || (float) $weight > 1) {
                $this->invalid("Cell I{$line} needs a numeric KPI weight between 0% and 100%.");
            }
            $weight = (int) round((float) $weight * 10000);
            $total += $weight;
            $target = $cells['F'.$line];
            $targetValue = $target['percent'] && $target['numeric'] && is_numeric($target['text']) ? round((float) $target['text'] * 100, 4) : null;
            $activities = $this->splitActivities($text('G'.$line));
            if ($activities === [] || count($activities) > 50) {
                $this->invalid("Cell G{$line} must contain between 1 and 50 activities.");
            }
            $rows[] = [
                'row' => $line, 'reference' => $reference, 'category' => $text('B'.$line), 'title' => $text('C'.$line),
                'measures' => preg_replace('/\h{2,}/u', ' ', $text('E'.$line)), 'target' => $targetValue === null ? $target['text'] : $targetValue.'%',
                'target_value' => $targetValue, 'source_document' => null, 'monitoring' => $text('H'.$line), 'weight' => $weight / 10000,
                'activities' => $activities,
            ];
        }
        if ($rows === [] || $total !== 10000) {
            $this->invalid('The KPI rows must allocate exactly 100% after rounding weights to two percentage decimal places. Found '.($total / 100).'%.');
        }
        usort($rows, fn (array $a, array $b): int => $a['row'] <=> $b['row']);

        return [
            'format' => 'pilot_bi',
            'year' => self::YEAR,
            'epf' => $epf[1],
            'epf_optional' => false,
            'excel_name' => $text('E1'),
            'rows' => $rows,
            'weight_total' => $total / 10000,
        ];
    }

    private function detectCpstlLayout(array $cells, callable $text, int $maxRow): ?array
    {
        $cols = range('A', 'J');
        $scanEnd = min(20, max($maxRow, 1));
        $best = null;

        for ($r = 1; $r <= $scanEnd; $r++) {
            $map = [];
            $hits = 0;
            $isSinhala = false;
            foreach ($cols as $col) {
                $val = $text($col.$r);
                if ($val === '') {
                    continue;
                }
                $lower = mb_strtolower(preg_replace('/\s+/u', ' ', $val));
                if (preg_match('/[\x{0D80}-\x{0DFF}]/u', $val)) {
                    $isSinhala = true;
                }
                if (! isset($map['category']) && (str_contains($lower, 'balance scorecard') || str_contains($lower, 'balanced scorecard') || str_contains($lower, 'perspective') || str_contains($lower, 'තුලිත ලකුණු') || str_contains($lower, 'දෘෂ්ටි'))) {
                    $map['category'] = $col;
                    $hits++;
                } elseif (! isset($map['kpa']) && (str_contains($lower, 'key performance area') || str_contains($lower, 'key result area') || str_contains($lower, 'kpa') || str_contains($lower, 'kra') || str_contains($lower, 'ප්‍රධාන කාර්ය සාධන') || str_contains($lower, 'කාර්ය සාධන ක්ෂේත්‍ර'))) {
                    $map['kpa'] = $col;
                    $hits++;
                } elseif (! isset($map['ref']) && ($lower === 'ref' || $lower === 'ref.' || str_contains($lower, ' ref') || str_ends_with($lower, 'ref') || $lower === 'ref no' || $lower === 'no' || $lower === 'no.' || $lower === 'අංකය' || $lower === 'අංක')) {
                    $map['ref'] = $col;
                    $hits++;
                } elseif (! isset($map['source_document']) && (str_contains($lower, 'source document') || str_contains($lower, 'evaluation') || str_contains($lower, 'මූලාශ්‍ර') || str_contains($lower, 'සාක්ෂි'))) {
                    $map['source_document'] = $col;
                    $hits++;
                } elseif (! isset($map['target']) && str_contains($lower, 'target')) {
                    $map['target'] = $col;
                    $hits++;
                } elseif (! isset($map['activities']) && (str_contains($lower, 'key activit') || str_contains($lower, 'activit') || str_contains($lower, 'ක්‍රියාකාරකම') || str_contains($lower, 'කාර්යය'))) {
                    $map['activities'] = $col;
                    $hits++;
                } elseif (! isset($map['monitoring']) && (str_contains($lower, 'monitoring') || str_contains($lower, 'frequency') || str_contains($lower, 'අධීක්ෂණ') || str_contains($lower, 'වාර'))) {
                    $map['monitoring'] = $col;
                    $hits++;
                } elseif (! isset($map['weight']) && (str_contains($lower, 'weight') || str_contains($lower, 'භාර පංගුව') || str_contains($lower, 'භාර') || str_contains($lower, 'බර') || $lower === '%' || str_contains($lower, 'allocation'))) {
                    $map['weight'] = $col;
                    $hits++;
                } elseif (! isset($map['measures']) && (str_contains($lower, 'key result') || str_contains($lower, 'kri') || str_contains($lower, 'kpi') || str_contains($lower, 'measure') || str_contains($lower, 'දර්ශක') || str_contains($lower, 'නිර්ණායක'))) {
                    $map['measures'] = $col;
                    $hits++;
                } elseif (! isset($map['weight']) && str_contains($lower, 'kpi measure')) {
                    $map['weight'] = $col;
                    $hits++;
                }
            }

            // Handle sheets where column I is labeled "KPI Measures" while column E is already measures
            if (isset($map['measures']) && ! isset($map['weight'])) {
                foreach (['I', 'H', 'G'] as $candidate) {
                    $cVal = mb_strtolower($text($candidate.$r));
                    if ($candidate !== $map['measures'] && ($cVal === 'kpi measures' || str_contains($cVal, 'weight') || str_contains($cVal, 'score'))) {
                        $map['weight'] = $candidate;
                        $hits++;
                        break;
                    }
                }
            }

            if ($hits >= 3 && (isset($map['kpa']) || isset($map['measures'])) && isset($map['weight'])) {
                if ($best === null || $hits > $best['hits']) {
                    $format = $isSinhala
                        ? 'sinhala_scorecard'
                        : (($map['category'] ?? null) === 'A' ? 'cpstl_ah' : 'cpstl_bi');
                    $best = ['header_row' => $r, 'map' => $map, 'hits' => $hits, 'format' => $format];
                }
            }
        }

        return $best;
    }

    private function parseFlexibleCpstlFormat(
        array $cells,
        callable $text,
        int $maxRow,
        array $detected,
        int $expectedYear,
        string $expectedEpf,
    ): array {
        $headerRow = $detected['header_row'];
        $map = $detected['map'];
        $format = $detected['format'];

        // Scan header section (rows 1..headerRow) for year, EPF, and name
        $detectedYear = null;
        $detectedEpf = '';
        $excelName = '';
        $cols = range('A', 'J');

        for ($r = 1; $r <= $headerRow; $r++) {
            for ($ci = 0; $ci < count($cols); $ci++) {
                $col = $cols[$ci];
                $val = $text($col.$r);
                if ($val === '') {
                    continue;
                }
                if ($detectedYear === null && preg_match('/\b(20\d{2})\b/', $val, $ym)) {
                    $detectedYear = (int) $ym[1];
                }
                $lower = mb_strtolower($val);
                if ($detectedEpf === '' && (str_contains($lower, 'epf') || str_contains($lower, 'employee no') || str_contains($lower, 'emp no') || str_contains($lower, 'සේවක අංක'))) {
                    if (preg_match('/(?:epf|employee\s*no|emp\s*no|සේවක\s*අංකය?)[^0-9]*([0-9]{3,10})/iu', $val, $em)) {
                        $detectedEpf = $em[1];
                    } else {
                        for ($next = $ci + 1; $next < min($ci + 3, count($cols)); $next++) {
                            $nv = $text($cols[$next].$r);
                            if (preg_match('/^([0-9]{3,10})(?:\s|$)/u', $nv, $em)) {
                                $detectedEpf = $em[1];
                                break;
                            }
                        }
                    }
                }
                if ($excelName === '' && (preg_match('/^(?:name|employee\s*name|නම)\s*:?/iu', $val))) {
                    if (preg_match('/^(?:name|employee\s*name|නම)\s*:\s*(.+)$/iu', $val, $nm)) {
                        $excelName = trim($nm[1]);
                    } elseif ($ci + 1 < count($cols) && $text($cols[$ci + 1].$r) !== '') {
                        $excelName = $text($cols[$ci + 1].$r);
                    }
                }
            }
        }
        if ($excelName === '') {
            $excelName = $text('E1') ?: $text('B5') ?: '';
        }

        $year = $detectedYear ?? $expectedYear;
        $catCol = $map['category'] ?? null;
        $kpaCol = $map['kpa'] ?? null;
        $refCol = $map['ref'] ?? null;
        $measCol = $map['measures'] ?? null;
        $srcCol = $map['source_document'] ?? null;
        $tgtCol = $map['target'] ?? null;
        $actCol = $map['activities'] ?? null;
        $monCol = $map['monitoring'] ?? null;
        $wCol = $map['weight'];

        $rawRows = [];
        $lastCategory = 'General';
        $autoRef = 1;

        for ($line = $headerRow + 1; $line <= $maxRow; $line++) {
            $catVal = $catCol ? $text($catCol.$line) : '';
            if ($catVal !== '' && ! preg_match('/^(total|grand total|එකතුව|prepared|approved|signature)/iu', $catVal)) {
                $lastCategory = $catVal;
            }

            $kpaVal = $kpaCol ? $text($kpaCol.$line) : '';
            $measVal = $measCol ? $text($measCol.$line) : '';
            $refVal = $refCol ? $text($refCol.$line) : '';
            $wCell = $cells[$wCol.$line] ?? null;
            $wText = $wCell['text'] ?? '';

            // Skip total / footer / blank rows
            $combinedLabel = mb_strtolower(trim($catVal.' '.$kpaVal.' '.$measVal));
            if ($combinedLabel === '' && $wText === '') {
                continue;
            }
            if (($wCell && $wCell['formula']) || preg_match('/\b(total|grand total|prepared by|approved by|agreed by|signature)\b|එකතුව|අත්සන/iu', $combinedLabel)) {
                continue;
            }
            if ($wText === '' && $kpaVal === '' && $measVal === '') {
                continue;
            }
            if ($wText === '') {
                continue;
            }

            $parsedWeight = $this->parseNumericWeight($wCell);
            if ($parsedWeight === null) {
                $this->invalid("Cell {$wCol}{$line} needs a numeric KPI weight between 0% and 100%.");
            }

            $title = $kpaVal !== '' ? $kpaVal : $measVal;
            if ($title === '') {
                continue;
            }
            if (count($rawRows) >= 20) {
                $this->invalid("Row {$line}: a plan supports up to 20 KPI rows.");
            }

            $reference = preg_replace('/[^0-9]/', '', $refVal);
            if ($reference === '') {
                $reference = (string) $autoRef;
            }
            $autoRef++;

            $sourceDoc = $srcCol ? $text($srcCol.$line) : '';
            $targetCell = $tgtCol ? ($cells[$tgtCol.$line] ?? null) : null;
            $targetValue = null;
            $targetText = '100%';
            if ($targetCell && $targetCell['text'] !== '') {
                $targetValue = $targetCell['percent'] && $targetCell['numeric'] && is_numeric($targetCell['text'])
                    ? round((float) $targetCell['text'] * 100, 4)
                    : null;
                $targetText = $targetValue === null ? $targetCell['text'] : $targetValue.'%';
            } else {
                $targetValue = 100.0;
            }

            $actText = $actCol ? $text($actCol.$line) : '';
            $activities = $actText !== '' ? $this->splitActivities($actText) : [$measVal !== '' ? $measVal : $title];
            if ($activities === [] || count($activities) > 50) {
                $this->invalid("Row {$line} must contain between 1 and 50 activities.");
            }

            $rawRows[] = [
                'row' => $line,
                'reference' => $reference,
                'category' => mb_substr($lastCategory, 0, 100),
                'title' => mb_substr($title, 0, 1000),
                'measures' => $measVal !== '' ? mb_substr(trim($measVal), 0, 1000) : mb_substr($title, 0, 1000),
                'source_document' => $sourceDoc !== '' ? mb_substr($sourceDoc, 0, 1000) : null,
                'target' => $targetText,
                'target_value' => $targetValue,
                'monitoring' => $monCol ? $text($monCol.$line) : '',
                'raw_weight' => $parsedWeight,
                'activities' => array_map(fn (string $a): string => mb_substr($a, 0, 1000), $activities),
            ];
        }

        if ($rawRows === []) {
            $this->invalid('No valid KPI rows were found below the table header.');
        }

        // Normalize whole-number percentages (e.g. 15, 20, 65 summing to 100) into decimals (0.15, 0.20, 0.65)
        $rawSum = array_sum(array_column($rawRows, 'raw_weight'));
        $scale = ($rawSum > 1.5 && abs($rawSum - 100) <= 0.5) ? 100.0 : 1.0;

        $total = 0;
        $usedRefs = [];
        $rows = [];
        foreach ($rawRows as $index => $r) {
            $wFraction = $r['raw_weight'] / $scale;
            if ($wFraction < 0 || $wFraction > 1) {
                $this->invalid("Row {$r['row']} needs a numeric KPI weight between 0% and 100%.");
            }
            $wBasis = (int) round($wFraction * 10000);
            $total += $wBasis;

            $ref = $r['reference'];
            if (isset($usedRefs[$ref])) {
                $ref = (string) ($index + 1);
                while (isset($usedRefs[$ref])) {
                    $ref = (string) ((int) $ref + 1);
                }
            }
            $usedRefs[$ref] = true;

            unset($r['raw_weight']);
            $r['reference'] = $ref;
            $r['weight'] = $wBasis / 10000;
            $rows[] = $r;
        }

        if ($total !== 10000) {
            $this->invalid('The KPI rows must allocate exactly 100% after rounding weights to two percentage decimal places. Found '.($total / 100).'%.');
        }

        return [
            'format' => $format,
            'year' => $year,
            'epf' => $detectedEpf,
            'epf_optional' => true,
            'excel_name' => $excelName,
            'rows' => $rows,
            'weight_total' => $total / 10000,
        ];
    }

    private function parseNumericWeight(?array $cell): ?float
    {
        if (! $cell || $cell['error'] || $cell['text'] === '') {
            return null;
        }
        $clean = trim(str_replace(['%', ','], '', $cell['text']));
        if (! is_numeric($clean)) {
            return null;
        }
        $val = (float) $clean;
        if (str_contains($cell['text'], '%') && $val > 1) {
            $val /= 100.0;
        }

        return $val;
    }

    private function splitActivities(string $text): array
    {
        $parts = preg_split('/(?:^|\R|\h{2,})\h*\d+[.)](?!\d)\h*/u', $text, -1, PREG_SPLIT_NO_EMPTY);
        $parts = array_values(array_filter(array_map('trim', $parts), fn (string $activity): bool => $activity !== ''));
        if (count($parts) === 1 && str_contains($parts[0], "\n")) {
            $lines = array_values(array_filter(array_map(fn (string $l) => trim(ltrim($l, "•-*• \t")), preg_split('/\R/u', $parts[0])), fn (string $l): bool => $l !== ''));
            if (count($lines) > 1 && count($lines) <= 50) {
                return $lines;
            }
        }

        return $parts;
    }

    private function mapFrequency(string $monitoring): ?string
    {
        $m = mb_strtolower(trim($monitoring));
        if ($m === '') {
            return 'Monthly';
        }
        if ($m === 'm' || str_contains($m, 'month') || str_contains($m, 'මාසික') || str_contains($m, 'daily') || str_contains($m, 'weekly')) {
            return 'Monthly';
        }
        if ($m === 'q' || str_contains($m, 'quarter') || str_contains($m, 'කාර්තු')) {
            return 'Quarterly';
        }
        if ($m === 'a' || $m === 'y' || str_contains($m, 'annual') || str_contains($m, 'year') || str_contains($m, 'වාර්ෂික')) {
            return 'Annually';
        }
        if (str_contains($m, 'complet') || str_contains($m, 'project') || str_contains($m, 'ad hoc')) {
            return 'On completion';
        }

        return 'Monthly';
    }

    private function toKpa(array $row, int $department, string $format = 'pilot_bi'): array
    {
        $reference = $row['reference'];
        if ($format === 'pilot_bi') {
            $notes = "Excel reference {$reference} (row {$row['row']})\n2026 target: {$row['target']}\nMonitoring: {$row['monitoring']}\nMeasures: {$row['measures']}";

            return [
                'code' => 'KPA-'.$reference, 'title' => $row['title'], 'category' => $row['category'],
                'department_id' => $department, 'weight' => $row['weight'], 'kpis' => [[
                    'code' => 'KPI-'.$reference, 'title' => $row['title'], 'weight' => 1, 'notes' => $notes,
                    'target_value' => $row['target_value'], 'target_unit' => $row['target_value'] === null ? null : 'percent',
                    'activities' => array_map(fn (string $title, int $index): array => [
                        'code' => 'ACT-'.$reference.'-'.($index + 1), 'title' => $title,
                    ], $row['activities'], array_keys($row['activities'])),
                ]],
            ];
        }

        // Formats B / C / D: preserve multi-line KPI Measures/KRI, Source Document, frequency & auto-balanced activity weights
        $actCount = count($row['activities']);
        $equalWeights = $this->equalWeights($actCount);
        $notesParts = ["Excel reference {$reference} (row {$row['row']})"];
        if (($row['monitoring'] ?? '') !== '') {
            $notesParts[] = 'Monitoring: '.$row['monitoring'];
        }
        if (($row['target'] ?? '') !== '') {
            $notesParts[] = 'Target: '.$row['target'];
        }
        $notes = mb_substr(implode("\n", $notesParts), 0, 1000);

        return [
            'code' => 'KPA-'.$reference,
            'title' => $row['title'],
            'category' => $row['category'],
            'department_id' => $department,
            'weight' => $row['weight'],
            'kpis' => [[
                'code' => 'KPI-'.$reference,
                'title' => $row['measures'] !== '' ? $row['measures'] : $row['title'],
                'weight' => 1,
                'notes' => $notes,
                'source_document' => $row['source_document'] ?? null,
                'target_value' => $row['target_value'] ?? 100,
                'target_unit' => 'percent',
                'frequency' => $this->mapFrequency((string) ($row['monitoring'] ?? '')),
                'direction' => 'higher',
                'activities' => array_map(function (string $title, int $index) use ($reference, $equalWeights, $row): array {
                    [$mode, $slaHours] = $this->inferExecutionMode($title, (string) ($row['title'] ?? ''));

                    return [
                        'code' => 'ACT-'.$reference.'-'.($index + 1),
                        'title' => $title,
                        'weight' => $equalWeights[$index],
                        'execution_mode' => $mode,
                        'sla_hours' => $slaHours,
                    ];
                }, $row['activities'], array_keys($row['activities'])),
            ]],
        ];
    }

    private function inferExecutionMode(string $activityTitle, string $kpaTitle): array
    {
        $act = mb_strtolower($activityTitle);
        $kpa = mb_strtolower($kpaTitle);

        // Delivery-first signals (projects, training, audits, updates, recommendations, plans, verifications)
        if (preg_match('/\b(train|training|certific|audit|verify|verification|implement|migrat|plan\b|budget|purchase|project|recommend|collect\s+feedback|dispose|patching|tagg|labell|inspect|update\s+.*(sop|polic|record|cabling)|trend\s+analysis|drill|awareness|4r)\b/u', $act)) {
            return ['delivery', null];
        }

        // Critical SLA operational signals (outages, hacking, security alerts, downtime, prompt user/network response)
        if (preg_match('/\b(hacking|unauthorized\s+access|suspicious|security\s+alert|outage|escalate\s+major|phishing)\b/u', $act.' '.$kpa)) {
            return ['operational', 2];
        }
        if (preg_match('/\b(downtime|sla|availability|respond\s+promptly|respond\s+quickly|troubleshoot|restore\s+service|remote\s+support|wi-?fi|firewall|antivirus|backup\s+link|unplanned)\b/u', $act.' '.$kpa)) {
            return ['operational', 4];
        }
        if (preg_match('/\b(absenteeism|attendance|duty\s+roster|safe\s+working|safety\s+risk|follow\s+(company|approved|cybersecurity|data\s+center)|monitor|maintain\s+regular|maintain\s+organized|identify\s+and\s+report\s+(missing|damaged|faulty)|inform\s+the\s+supervisor)\b/u', $act.' '.$kpa)) {
            return ['operational', 24];
        }

        return ['delivery', null];
    }

    private function equalWeights(int $count): array
    {
        if ($count <= 1) {
            return [1.0];
        }
        $base = (int) floor(10000 / $count);
        $remainder = 10000 - ($base * $count);
        $weights = [];
        for ($i = 0; $i < $count; $i++) {
            $weights[] = ($base + ($i < $remainder ? 1 : 0)) / 10000;
        }

        return $weights;
    }

    private function percentageStyles(ZipArchive $zip): array
    {
        if ($zip->locateName('xl/styles.xml') === false) {
            return [];
        }
        $styles = $this->xml($zip, 'xl/styles.xml');
        $formats = [9 => true, 10 => true];
        foreach ($styles->numFmts?->numFmt ?? [] as $format) {
            if (preg_match('/^[#0.,]+%$/D', (string) $format['formatCode'])) {
                $formats[(int) $format['numFmtId']] = true;
            }
        }
        $percentages = [];
        foreach ($styles->cellXfs?->xf ?? [] as $format) {
            $percentages[] = isset($formats[(int) $format['numFmtId']]) ? true : null;
        }

        return $percentages;
    }

    private function cellText(SimpleXMLElement $node): string
    {
        return (string) $node->t.implode('', array_map(fn (SimpleXMLElement $run): string => (string) $run->t, iterator_to_array($node->r, false)));
    }

    private function xml(ZipArchive $zip, string $path): SimpleXMLElement
    {
        $info = $zip->statName($path);
        if (! $info || $info['size'] > 8 * 1024 * 1024) {
            $this->invalid('The workbook is incomplete or exceeds the import size limit.');
        }
        $xml = $zip->getFromName($path);
        if ($xml === false || str_contains($xml, "\0") || stripos($xml, '<!DOCTYPE') !== false || stripos($xml, '<!ENTITY') !== false) {
            $this->invalid('The workbook contains unsupported XML.');
        }
        $document = simplexml_load_string($xml, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        if ($document === false) {
            $this->invalid('The workbook contains invalid XML.');
        }

        return $document;
    }

    private function invalid(string $message): never
    {
        throw ValidationException::withMessages(['workbook' => $message]);
    }
}
