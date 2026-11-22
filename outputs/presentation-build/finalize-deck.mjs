import fs from 'node:fs/promises';
import {finalizePresentation} from 'file:///C:/Users/ASUS/.codex/plugins/cache/openai-primary-runtime/presentations/26.1119.11507/skills/presentations/container_tools/artifact_tool_utils.mjs';
const root='D:/KPI dashboard system';
const sk='C:/Users/ASUS/.codex/plugins/cache/openai-primary-runtime/presentations/26.1119.11507/skills/presentations';
const meta=JSON.parse(await fs.readFile(root+'/outputs/presentation-build/deck-meta.json','utf8'));
await fs.mkdir(root+'/outputs/presentations',{recursive:true});
const r=await finalizePresentation({workspaceDir:root,candidatePath:root+'/outputs/presentation-build/candidate.pptx',finalPath:root+'/outputs/presentations/CPSTL Full System Screen Guide.pptx',pythonExecutable:'C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',integrityValidatorPath:sk+'/container_tools/inspect_presentation_package_integrity.py',layoutValidatorPath:sk+'/container_tools/inspect_presentation_layout_geometry.py',layoutArgs:['--expected-slide-size-emu','12192000,6858000','--validate-bullet-geometry','--validate-heading-fit',...meta.tables.flatMap(n=>['--require-native-table-slide',String(n)])],requiredNativeTableOwnerSlides:meta.tables,requiredNativeChartOwnerSlides:[],tableArithmeticContracts:[{slide:38,table:1,label_column:0,total_row:4,value_columns:[2],component_rows:[1,2,3]}],fontPolicy:{basis:'design',families:['Arial']},verifyArtifactToolImport:true,receiptPath:root+'/outputs/presentation-build/validation-full-screen-guide.json'});
console.log(JSON.stringify(r));






