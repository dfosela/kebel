# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).
Versionado semántico: MAJOR cuando algo rompe compatibilidad (formato de
`.kebel/kebel.config.json`, flags de `kb`...), MINOR cuando se añade una
tarea/feature nueva (una card de `TASKS.md` completa), PATCH para fixes
sin nueva funcionalidad.

## [0.9.0] - 2026-12-14
### Added
- Árbitro de reserva: si no hay hormiga soldado, o su IA no responde, la portera
  propone el arreglo y lo habla con la obrera hasta ponerse de acuerdo (3 rondas
  como máximo). Después la portera te cuenta en primera persona qué falló, por
  qué y su arreglo, diciendo qué IA es cada hormiga. Con una sola IA, esa misma
  propone el arreglo y avisa de que escribió el código.
- Tú aceptas el arreglo o lo corriges: en la terminal, o desde el chat de tu IA
  con `kb soldado --corrige "lo que quieres"`. Las IAs lo rehacen con tu
  corrección y te lo enseñan otra vez.

### Changed
- Sin hormiga soldado, el cambio nunca pasa sin arreglo: ya no existe "aprobar
  tal como está". Solo una tercera IA puede anular a la portera.
- Antigravity (`agy`) revisa con esfuerzo bajo: los mismos veredictos, menos
  cuota y unas tres veces más rápido.

## [0.8.0] - 2026-12-10
### Added
- Instalación con un solo copia y pega: le das a tu IA el enlace a `go.md` y ella
  instala Kebel, te ayuda a conectar tus IAs y deja el proyecto listo. Tú solo
  inicias sesión.
- Si `.kebel/kebel.config.json` tiene un rol que Kebel no conoce, `kb` para y dice
  cuál es, en qué archivo y cuáles son los válidos. En una terminal te pregunta si
  sigues sin ese rol o paras para arreglarlo; sin terminal, para. `kb init` sigue
  funcionando para volver a elegir los roles.

### Changed
- Los roles se llaman como castas de hormiga (la reina eres tú): hormiga obrera
  (antes coder), hormiga portera (antes reviewer) y hormiga soldado (antes
  solomon). `kb init --roles obrera=…,portera=…,soldado=…`. Los nombres antiguos
  se siguen aceptando y una configuración antigua se convierte sola al leerla.
- `kb soldado` arbitra un rechazo de la portera. `kb solomon` sigue funcionando,
  con un aviso de que ahora es `kb soldado`.
- `kb init` propone Antigravity (`agy`) como tercera IA, antes que Gemini: con
  cuentas personales de Google, Gemini CLI ya no funciona.

## [0.7.2] - 2026-12-09
### Fixed
- El control del commit fallaba al azar con un diff ya aprobado ("El diff
  staged cambió desde la revisión"): una letra con tilde partida entre dos
  trozos de la salida de git se estropeaba y cambiaba el hash. La salida se lee
  ya como UTF-8 sin partir caracteres.

## [0.7.1] - 2026-12-06
### Fixed
- Todo veredicto trae explicación: el revisor y solomon devuelven siempre un
  motivo y la lista de problemas (dónde, qué falla y cómo arreglarlo), que
  `kb review` muestra uno a uno. Un rechazo sin ningún problema concreto
  cuenta como aprobado, con su motivo; un hallazgo de seguridad siempre
  bloquea. Un veredicto sin motivo es un error claro.
- Un diff demasiado grande para la IA (Codex: 1.048.576 caracteres) se avisa
  antes de enviarlo, con su tamaño y cómo partir el commit. Si una IA falla,
  se ve su error real en vez de solo "exited with code 1".

## [0.7.0] - 2026-12-03
### Added
- `kb card add "<título>" --before <id>` / `--after <id>` y
  `kb card move <id> --before <id>` / `--after <id>`: elegir la posición de una
  tarea.
- `kb card remove <id>` borra una tarea, y `kb card reset` vacía la lista para
  empezar de cero (pregunta antes; sin terminal pide `--yes`).
- `kb card sync` añade a los `AGENTS.md`/`CLAUDE.md` existentes las reglas
  nuevas de Kebel tras actualizarlo.
- `AGENTS.md`/`CLAUDE.md` dicen que se trabaja en una rama, no en la base.
### Fixed
- `kb solomon` y `kb review` con agy fallaban en Windows con `spawn
  ENAMETOOLONG` si el diff era grande: agy recibe ahora el prompt por stdin.
- La IA ya no lee el contenido de los lockfiles (solo sabe que cambiaron; el
  veredicto sigue cubriéndolos), ni `.kebel/verdict.json`, `.kebel/cards.json`
  o `TASKS.md`, que además salen del hash del veredicto. `kb review` ya no se
  rechaza a sí mismo por su propio `verdict.json`.
- `kb review` ejecuta los tests antes de llamar a la IA: si fallan, rechaza sin
  gastar tokens; si pasan, se lo dice al revisor.
- El revisor y solomon no deben rechazar versiones o paquetes por no
  conocerlos, ni rechazar sin señalar un problema concreto.
- `kb review` en la rama base avisa antes de revisar, en vez de dejar que el
  commit falle después.
- El gate TDD cubre también `.jsx`, `.ts`, `.tsx`, `.mjs` y `.cjs`.

## [0.6.0] - 2026-12-02
### Added
- `kb report "<qué pasó>" [--command] [--error] [--publish]`: envía un error de
  Kebel como issue. Quita rutas de usuario, emails y tokens; sin `--publish`
  enseña el reporte y un enlace de GitHub ya rellenado, con `--publish` lo
  envía con la sesión de `gh`.
- `kb issues`: lista las issues abiertas de Kebel, para quien lo mantiene.
- `AGENTS.md`/`CLAUDE.md` piden a la IA proponer `kb report` cuando un comando
  `kb` falle, y publicar solo con el sí del usuario.
### Fixed
- `TASKS.md` guardado con BOM por algunos editores de Windows ya no pierde una
  sección.

## [0.5.0] - 2026-11-23
### Added
- `TASKS.md`: `kb init` lo crea en la raíz del proyecto. Es la lista de tareas
  que ve y edita la persona, sincronizada con las tarjetas de Kebel en los dos
  sentidos: `kb card add/list/move` recogen antes los cambios hechos a mano y
  lo dejan al día después.
- Lo escrito en "Cola del usuario", o una línea añadida a mano sin id, pasa a
  tarea "por revisar". Una línea borrada a mano pasa la tarea a Descartado.
- `kb card sync`: recoge los cambios de `TASKS.md` y lista las tareas por
  revisar con instrucciones para que la IA las reescriba, divida y ordene.
- `AGENTS.md`/`CLAUDE.md` llevan las reglas de trabajo con `TASKS.md` para la
  IA. En proyectos que ya los tenían, `kb init` las añade una sola vez.

## [0.4.0] - 2026-11-18
### Added
- `kb init --reconfigure`: vuelve a detectar las IAs y a repartir los roles
  sobre una configuración existente, conservando la rama base guardada.
  `kb init` sobre un proyecto ya inicializado explica cómo hacerlo.
- `kb init` propone qué IA hace cada rol y deja cambiarlo: Enter acepta la
  propuesta y también se puede escribir otra IA disponible. Sin terminal
  interactiva reparte por orden, como antes.
- Si `kb init` se ejecuta sin una persona delante (por ejemplo, lo lanza un
  asistente de IA), Kebel no decide: le pide a la IA que pregunte a su
  usuario qué IAs añadir y qué IA quiere en cada rol.
- `kb init --roles coder=<ia>,reviewer=<ia>,solomon=<ia>` aplica un reparto
  sin preguntar. Un rol desconocido o una IA no disponible o repetida da un
  error claro.
### Fixed
- Gemini salía siempre como no disponible con su CLI actual (0.68), que
  rechaza `-p` sin valor. Los errores largos de una IA se recortan a una
  línea.

## [0.3.0] - 2026-11-18
### Added
- `kb init` muestra qué IAs detecta (Claude, ChatGPT/Codex, Gemini,
  Antigravity) y, para cada una que falta, por qué: no instalada o sin
  sesión iniciada.
- `kb init` pregunta si quieres iniciar sesión en una IA instalada sin
  sesión, o instalar por npm e iniciar sesión en las que no tienes, y vuelve
  a comprobarlas antes de repartir los roles. Sin terminal interactiva solo
  explica cómo añadirlas.
### Fixed
- Codex salía como no disponible en carpetas nuevas: `kb init` comprobaba las
  IAs antes de crear el repositorio git, y Codex no funciona fuera de uno.
- `npm publish` ya no avisa de que la ruta del comando `kb` no es válida.

## [0.2.2] - 2026-11-16
### Fixed
- `kb init` ya no se rompe con un volcado de error de Node cuando la carpeta
  todavía no es un repositorio git: ahora ejecuta `git init` y continúa.

## [0.2.1] - 2026-11-02
### Fixed
- Bypass del gate de revisión vía negación en texto libre o JSON citado en
  `verdictParser.js`.
- `tddCheck.js` ya no bloquea borrados de archivos ni confía en el disco en
  vez de en git.
- Inyección de shell en el script del hook de pre-commit (`gitHooks.js`):
  se escapa `binPath` antes de insertarlo.
- URL de repo y mención a un comando inexistente corregidas en
  `scaffold.js`.
- `adr add`/`adr list` envueltos en try/catch en `cli.js`, igual que el
  resto de comandos que mutan estado.
- `runInit` ya no crashea sin capturar en detached HEAD.
- `shell: true` ahora es condicional a Windows en `providerArgs.js`
  (claude/codex/gemini).
- `installPreCommitHook` hace backup y avisa antes de sobrescribir un hook
  de pre-commit ajeno.
### Added
- Tests de cobertura para `kebelConfig.js`.
### Changed
- Deduplicada la invocación de proveedor repetida en
  review/solomon/diffSummary/doctor (`buildProviderCall`).
- Documentado el modelo de confianza procedimental del verdict store (sin
  firma criptográfica).

## [0.2.0] - 2026-10-29

### Added

- `kb init`: detección de proveedores de IA por login real (no solo binario
  instalado), asignación de roles coder/reviewer/solomon, scaffolding de
  `AGENTS.md`/`CLAUDE.md`, instalación del gate de git, y un mensaje de
  bienvenida explicando los 3 roles y los comandos básicos.
- `kb review --staged`: motor de revisión cruzada real; si no hay un
  segundo proveedor de IA logado, corre los tests del proyecto y pide
  aprobación manual con un resumen del diff generado por el coder
  (veredicto `reviewer: "human"`, nunca disfrazado de revisión por IA).
- `kb solomon`: arbitraje de terceros cuando se discrepa de un rechazo del
  reviewer; nunca overridea un hallazgo de seguridad.
- `kb adr add/list`: ADRs ligeras en markdown bajo `.kebel/adrs/`.
- `kb card add/list/move`: tracking plano de tareas en `.kebel/cards.json`.
- `kb doctor`: diagnóstico del setup (git, config, login real de cada
  proveedor asignado, Squeezr).
- `kb git-gate-check` (hook de pre-commit): bloquea el commit sin un
  veredicto de revisión aprobado y vigente, en la rama base directamente
  (branch-first), o sin un test correspondiente para cada archivo de
  `src/` tocado (TDD-first mínimo viable).
- `kb setup`: detección/instalación automática de Squeezr como proxy de
  compresión de contexto por defecto.

## [0.1.0] - 2026-08-18

### Added

- Esqueleto inicial del CLI (`kb --version`, `kb --help`).
- Setup inicial del proyecto: estructura, roles cross-AI fijos para el
  dogfooding (coder=Claude, reviewer=Antigravity, solomon=Codex), ADR de
  estrategia de integración con proveedores (CLI subprocess vs API directa).
