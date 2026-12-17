import { ensureSqueezr as defaultEnsureSqueezr } from './squeezr.js';
import { run as defaultRun, runCapture as defaultRunCapture } from './exec.js';
import { runInit as defaultRunInit } from './init.js';
import { parseRolesArg } from './rolePicker.js';
import { syncTasks as defaultSyncTasks } from './tasksSync.js';
import { addMissingRules as defaultAddMissingRules } from './scaffold.js';
import { buildReport, issueUrl, publishReport as defaultPublishReport } from './report.js';
import { homedir } from 'node:os';
import { listOpenIssues as defaultListOpenIssues, formatIssues, ISSUES_URL } from './issues.js';
import { reviewStaged as defaultReviewStaged } from './review.js';
import { checkGitGate as defaultCheckGitGate } from './gitGate.js';
import { checkTddGate as defaultCheckTddGate } from './tddCheck.js';
import { runSolomon as defaultRunSolomon } from './solomon.js';
import { addAdr as defaultAddAdr, listAdrs as defaultListAdrs, parseAdrAddArgs } from './adr.js';
import {
  addCard as defaultAddCard,
  listCards as defaultListCards,
  moveCard as defaultMoveCard,
  reorderCard as defaultReorderCard,
  removeCard as defaultRemoveCard,
  resetCards as defaultResetCards,
  parseCardAddArgs,
} from './card.js';
import { runDoctor as defaultRunDoctor } from './doctor.js';
import { askHumanApproval as defaultAskHumanApproval } from './humanApproval.js';
import { resolveUnknownRoles as defaultResolveUnknownRoles } from './kebelConfig.js';
import { formatDoctorReport, isDoctorHealthy } from './doctorFormat.js';
import { setAiReminder as defaultSetAiReminder } from './aiReminder.js';
import { createProgress } from './progress.js';
import { assertWorkCommitted as defaultAssertWorkCommitted } from './closeGuard.js';

const USAGE = `Usage: kb [command] [options]

Commands:
  init            Detect AI providers, assign the obrera/portera/soldado roles and set up Squeezr
  init --reconfigure
                  On an existing setup: detect the AIs again and re-assign the roles
  init --roles obrera=<ai>,portera=<ai>,soldado=<ai>
                  Assign the roles without asking (for an AI assistant relaying its user's choice)
  setup          Detect/install Squeezr and configure it as the default proxy
  review --staged Review the staged diff with the configured reviewer and record a verdict
  soldado         Arbitrate a rejected review verdict with the configured soldado provider
                  (refuses to run on a security finding — that is never overridable)
  adr add <title> [--context ...] [--decision ...] [--consequences ...]
                  Record a lightweight ADR under .kebel/adrs/
  adr list        List the recorded ADRs
  card add <title> [--id <id>] [--before <id> | --after <id>]
                  Track a new card under .kebel/cards.json (pending, at the end unless placed)
  card list       List every tracked card, in order
  card move <id> <status>
                  Move a card to pending/running/done/skipped (done needs the work committed)
  card move <id> --before <id> | --after <id>
                  Reorder a card without changing its status
  card remove <id>
                  Delete a card and its line in TASKS.md
  card reset [--yes]
                  Delete every card and start TASKS.md over (asks first; --yes skips the question)
  card sync       Pick up hand edits and the queue in TASKS.md, and list the tasks to review
  report "<what happened>" [--command "<cmd>"] [--error "<error>"] [--publish]
                  Report a Kebel bug: shows it without personal data and a prefilled GitHub link;
                  --publish opens the issue with your gh session
  issues          List the open issues reported on Kebel (for its maintainer)
  recordar off|on Turn off (or back on) the reminder to connect three different AIs
  doctor          Diagnose the setup: git, config, every assigned AI provider
                  (login included, not just that the binary exists) and Squeezr
  git-gate-check  Internal: verify the last review verdict still matches the staged diff
                  and that every staged src/ file has a matching tests/ file
                  (used by the pre-commit hook)

Options:
  --version   Print the kb version
  --help      Print this help
`;

export async function runCli(
  argv,
  {
    version,
    stdout,
    ensureSqueezr = defaultEnsureSqueezr,
    run = defaultRun,
    runCapture = defaultRunCapture,
    runInit = defaultRunInit,
    reviewStaged = defaultReviewStaged,
    checkGitGate = defaultCheckGitGate,
    checkTddGate = defaultCheckTddGate,
    runSolomon = defaultRunSolomon,
    addAdr = defaultAddAdr,
    listAdrs = defaultListAdrs,
    addCard = defaultAddCard,
    listCards = defaultListCards,
    moveCard = defaultMoveCard,
    reorderCard = defaultReorderCard,
    removeCard = defaultRemoveCard,
    resetCards = defaultResetCards,
    assertWorkCommitted = defaultAssertWorkCommitted,
    isInteractive = Boolean(process.stdin.isTTY),
    askHumanApproval = defaultAskHumanApproval,
    runDoctor = defaultRunDoctor,
    syncTasks = defaultSyncTasks,
    addMissingRules = defaultAddMissingRules,
    publishReport = defaultPublishReport,
    listOpenIssues = defaultListOpenIssues,
    resolveUnknownRoles = (deps) => defaultResolveUnknownRoles({ cwd: process.cwd(), ...deps }),
    // bin/kb.js wires the real npm check; left out (tests), there is nothing to check.
    notifyUpdate = async () => {},
    // Same for the reminder to connect three AIs: bin/kb.js wires the real one.
    remindAis = async () => {},
    setAiReminder = defaultSetAiReminder,
    binPath,
  },
) {
  if (argv.includes('--version')) {
    stdout.write(`${version}\n`);
    return 0;
  }
  if (argv.includes('--help')) {
    stdout.write(USAGE);
    return 0;
  }
  const log = (msg) => stdout.write(`${msg}\n`);
  // A live "Revisando con codex… 12 s" line while an AI answers, only where it can redraw.
  const progress = createProgress({ write: (text) => stdout.write(text), isInteractive });
  // The pre-commit hook runs the gate on every commit: it stays quiet and offline.
  if (argv[0] !== 'git-gate-check') await notifyUpdate({ currentVersion: version });
  if (argv[0] === 'recordar') {
    const switches = { off: false, on: true };
    if (!Object.hasOwn(switches, argv[1])) {
      log('Uso: kb recordar off | on  (apaga o enciende el aviso de conectar 3 IAs)');
      return 1;
    }
    await setAiReminder({ enabled: switches[argv[1]] });
    log(switches[argv[1]] ? 'Te recordaré conectar 3 IAs cuando falte alguna.' : 'No volveré a recordarte conectar 3 IAs.');
    return 0;
  }
  // init is exempt: choosing the roles again is one way to repair the config.
  if (argv[0] !== 'init' && !(await resolveUnknownRoles({ isInteractive, askHumanApproval, log }))) return 1;
  // Not while choosing the AIs (init) nor on every commit (the gate).
  if (!['init', 'git-gate-check'].includes(argv[0])) await remindAis();
  if (argv[0] === 'setup') {
    await ensureSqueezr({ run, log });
    return 0;
  }
  if (argv[0] === 'init') {
    try {
      const rolesAt = argv.indexOf('--roles');
      const requestedRoles = rolesAt === -1 ? undefined : parseRolesArg(argv[rolesAt + 1] ?? '');
      await runInit({
        run,
        runCapture,
        log,
        ensureSqueezr,
        binPath,
        reconfigure: argv.includes('--reconfigure'),
        requestedRoles,
      });
      return 0;
    } catch (error) {
      log(`✗ ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'review' && argv.includes('--staged')) {
    try {
      const record = await reviewStaged({ runCapture, log, isInteractive, progress });
      const securityNote = record.securityFinding ? ' (hallazgo de seguridad)' : '';
      log(`Veredicto: ${record.verdict}${securityNote} — ${record.reason}`);
      return record.verdict === 'approved' ? 0 : 1;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'soldado' || argv[0] === 'solomon') {
    if (argv[0] === 'solomon') log('Aviso: "kb solomon" ahora es "kb soldado". El nombre antiguo dejará de funcionar.');
    try {
      const correction = argv.includes('--corrige') ? (argv[argv.indexOf('--corrige') + 1] ?? '') : undefined;
      const record = await runSolomon({ runCapture, log, isInteractive, correction, progress });
      log(`Veredicto de la hormiga soldado: ${record.verdict} — ${record.reason}`);
      return record.verdict === 'approved' ? 0 : 1;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'adr' && argv[1] === 'add') {
    const { title, context, decision, consequences } = parseAdrAddArgs(argv.slice(2));
    if (!title) {
      log('Error: falta el título de la ADR. Uso: kb adr add "<título>" [--context "..."] [--decision "..."] [--consequences "..."]');
      return 1;
    }
    try {
      const { filename } = await addAdr({ title, context, decision, consequences });
      log(`ADR creada: .kebel/adrs/${filename}`);
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'adr' && argv[1] === 'list') {
    try {
      const adrs = await listAdrs({});
      if (adrs.length === 0) {
        log('No hay ADRs todavía. Usa "kb adr add <título>" para crear una.');
        return 0;
      }
      adrs.forEach((adr) => log(`${adr.filename} — [${adr.status}] ${adr.title} (${adr.date})`));
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'card' && argv[1] === 'add') {
    const { title, id, before, after } = parseCardAddArgs(argv.slice(2));
    if (!title) {
      log('Error: falta el título de la card. Uso: kb card add "<título>" [--id "<id>"] [--before|--after <id>]');
      return 1;
    }
    try {
      const card = await addCard({ title, id: id || undefined, before: before || undefined, after: after || undefined });
      log(`Card creada: ${card.id} [${card.status}] ${card.title}`);
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'card' && argv[1] === 'list') {
    const cards = await listCards({});
    if (cards.length === 0) {
      log('No hay cards todavía. Usa "kb card add <título>" para crear una.');
      return 0;
    }
    cards.forEach((card) => log(`${card.id} [${card.status}] ${card.title}`));
    return 0;
  }
  if (argv[0] === 'card' && argv[1] === 'sync') {
    try {
      const updatedRules = await addMissingRules({});
      if (updatedRules.length > 0) log(`Reglas nuevas de Kebel añadidas a ${updatedRules.join(' y ')}: léelas.`);
      const { cards, toReview } = await syncTasks({});
      log(`TASKS.md sincronizado: ${cards.length} tareas.`);
      if (toReview.length > 0) {
        log('Por revisar (escritas a mano o en la Cola del usuario):');
        toReview.forEach((card) => log(`  - \`${card.id}\` — ${card.title}`));
        log('Reescríbelas en TASKS.md: título claro con su id (`id` — título), divide las grandes en');
        log('varias líneas con su propio id, quita "(por revisar)", ordénalas en Pendiente y vuelve a');
        log('ejecutar kb card sync. Si alguna no está clara, pregunta a tu usuario antes.');
      }
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'card' && argv[1] === 'remove') {
    if (!argv[2]) {
      log('Error: uso: kb card remove <id>');
      return 1;
    }
    try {
      await removeCard({ id: argv[2] });
      log(`${argv[2]} borrada.`);
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'card' && argv[1] === 'reset') {
    if (!argv.includes('--yes')) {
      if (!isInteractive) {
        log('Error: kb card reset borra todas las tareas. Sin terminal interactiva, confírmalo con tu');
        log('usuario y ejecuta kb card reset --yes.');
        return 1;
      }
      const confirmed = await askHumanApproval({ promptText: '¿Borrar todas las tareas y vaciar TASKS.md? [s/N] ' });
      if (!confirmed) {
        log('No se ha borrado nada.');
        return 1;
      }
    }
    try {
      await resetCards({});
      log('Lista de tareas vacía: TASKS.md empieza de cero.');
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'card' && argv[1] === 'move' && ['--before', '--after'].includes(argv[3])) {
    const [, , id, flag, reference] = argv;
    try {
      const options = flag === '--before' ? { before: reference } : { after: reference };
      const card = await reorderCard({ id, before: undefined, after: undefined, ...options });
      log(`${card.id} movida ${flag === '--before' ? 'antes de' : 'después de'} ${reference}`);
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'card' && argv[1] === 'move') {
    const [, , id, status] = argv;
    if (!id || !status) {
      log('Error: uso: kb card move <id> <pending|running|done|skipped>');
      return 1;
    }
    try {
      if (status === 'done') await assertWorkCommitted({ runCapture, cwd: process.cwd() });
      const card = await moveCard({ id, status });
      log(`${card.id} → ${card.status}`);
      return 0;
    } catch (error) {
      log(`Error: ${error.message}`);
      return 1;
    }
  }
  if (argv[0] === 'report') {
    const valueOf = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
    const description = argv[1] && !argv[1].startsWith('--') ? argv[1] : '';
    if (!description) {
      log('Error: uso: kb report "<qué pasó>" [--command "<comando>"] [--error "<error>"] [--publish]');
      return 1;
    }
    const report = buildReport({
      description,
      command: valueOf('--command'),
      error: valueOf('--error'),
      version,
      platform: `${process.platform}-${process.arch}`,
      node: process.version,
      home: homedir(),
    });
    log(`--- reporte ---\n# ${report.title}\n\n${report.body}\n---------------`);
    if (!argv.includes('--publish')) {
      log(`Para enviarlo, ábrelo aquí y pulsa "Submit new issue": ${issueUrl(report)}`);
      log('O publícalo directamente con tu sesión de gh añadiendo --publish (el repo es público).');
      return 0;
    }
    try {
      log(`✓ Reporte enviado: ${await publishReport(report)}`);
      return 0;
    } catch (error) {
      log(`✗ No se pudo publicar: ${error.stderr?.trim() || error.message}`);
      log(`Puedes enviarlo a mano aquí: ${issueUrl(report)}`);
      return 1;
    }
  }
  if (argv[0] === 'issues') {
    try {
      formatIssues(await listOpenIssues()).forEach((line) => log(line));
      return 0;
    } catch (error) {
      log(`✗ No se pudieron leer las issues: ${error.stderr?.trim() || error.message}`);
      log(`Necesitas gh instalado y con sesión iniciada. También puedes verlas en ${ISSUES_URL}`);
      return 1;
    }
  }
  if (argv[0] === 'doctor') {
    const results = await runDoctor({ runCapture });
    formatDoctorReport(results).forEach((line) => log(line));
    return isDoctorHealthy(results) ? 0 : 1;
  }
  if (argv[0] === 'git-gate-check') {
    const gateResult = await checkGitGate({ runCapture });
    if (!gateResult.ok) {
      log(`✗ Commit bloqueado: ${gateResult.reason}`);
      return 1;
    }
    const tddResult = await checkTddGate({ runCapture });
    if (!tddResult.ok) {
      log(`✗ Commit bloqueado: ${tddResult.reason}`);
      return 1;
    }
    log('✓ Gate de git: veredicto válido.');
    return 0;
  }
  stdout.write(USAGE);
  return 0;
}
