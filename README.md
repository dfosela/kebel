# Kebel

Kebel es un orquestador de IA ligero para desarrollo con IA, pensado para
quien **no** tiene suscripciones grandes (Claude Max, ChatGPT Pro...) y
necesita ahorrar tokens al máximo, sin renunciar a las garantías de un
método de desarrollo riguroso: TDD-first, revisión cruzada entre IAs y
gates de git reales.

Kebel es un proyecto nuevo, con un subconjunto reducido de funcionalidad
frente a los orquestadores multiagente más completos del mercado, y foco
explícito en eficiencia de tokens.

## Lo que Kebel NO recorta

Aunque el alcance es reducido, el método no se recorta:

- **TDD-first estricto** — ningún código de producción sin un test que falle
  primero; la suite nunca se deja en rojo entre commits.
- **Revisión cruzada obligatoria en cada commit** — un modelo distinto al que
  escribió el código lo revisa antes de entrar (`kb review --staged`).
  Si solo hay una IA logada, `kb review --staged` nunca la hace revisarse a
  sí misma: corre los tests del proyecto (rechaza directo si fallan) y pide
  la aprobación explícita del usuario, con un resumen del diff en lenguaje
  llano generado por esa misma IA — el veredicto queda marcado como
  `reviewer: "human"`, nunca disfrazado de revisión por IA.
- **Hallazgos de seguridad no overrideables**, ni siquiera en arbitraje.
- **Branch-first** — la rama base solo se mueve vía PR.
- **Gate de git real** — sin veredicto de revisión válido y con el hash del
  diff intacto, el commit se rechaza. El veredicto se guarda como JSON plano
  sin firma criptográfica: es un gate de confianza procedimental, no una
  garantía criptográfica — lo que de verdad importa es la revisión humana
  antes de mergear.

## Lo que Kebel SÍ recorta (filosofía lite)

Los orquestadores multiagente más completos tienen piezas pensadas para
equipos/proyectos grandes que Kebel deliberadamente **no** replica, porque
el público de Kebel no las necesita y cada una cuesta tokens,
infraestructura o fricción de setup:

- **Sin servidor ni dashboard** — las tareas viven en `TASKS.md`, un markdown que
  lees y editas tú, sincronizado con `.kebel/cards.json` (`kb card`), no en un board
  compartido con backend.
- **Sin RAG semántico ni base vectorial** — Kebel no indexa el repo, confía
  en que el modelo lea el código directamente.
- **Sin Sonar/Semgrep/OSV-Scanner por defecto** — ni Docker como dependencia
  implícita del flujo de revisión; la revisión cruzada (`kb review --staged`)
  es la capa de calidad, no un análisis estático adicional.
- **Sin policy-as-code ni gobierno con firma móvil** — un solo archivo de
  config por proyecto (`.kebel/kebel.config.json`), sin excepciones temporales
  que haya que auditar.
- **Sin lanes/worktrees aislados** — se trabaja rama a rama en el checkout
  normal.
- **Sin roles adicionales** (planner, researcher, tester, security, triage...)
  — solo los tres imprescindibles para la revisión cruzada: la hormiga
  obrera, la hormiga portera y la hormiga soldado (ver [Las hormigas](#las-hormigas)).

Si al construir una tarea de Kebel la implementación natural se parece a
alguna de estas piezas más pesadas, es una señal de que se está
sobre-construyendo: hay que decirlo y simplificar antes de escribir código.

## Uso

```sh
npm install -g kebel-code
kb init
```

`kb init` crea el repositorio git si no existe, enseña qué IAs detecta
(Claude, ChatGPT/Codex, Antigravity, Gemini) y por qué falta alguna, te
ofrece iniciar sesión o instalar las que faltan, y propone qué IA hace cada
rol: Enter acepta la propuesta y también puedes escribir otra.

Gemini CLI va la última: en diciembre de 2026, con una cuenta personal de Google,
responde "This client is no longer supported for Gemini Code Assist for individuals"
y pide pasarse a Antigravity. Si te sale ese mensaje, conecta Antigravity (`agy`).

¿Has añadido una IA o quieres cambiar los roles? `kb init --reconfigure`
lo repite sobre la configuración que ya tienes. Para elegirlos tú:
`kb init --reconfigure --roles obrera=claude,portera=codex,soldado=agy`.

### Las tareas: `TASKS.md`

`kb init` crea `TASKS.md`, donde ves qué se está haciendo y en qué orden. Tu IA
reparte tu encargo en tareas y las hace por ese orden. Puedes editarlo a mano:
escribe lo que quieras en "Cola del usuario", mueve líneas o marca `[x]`. Antes de
cada tarea, tu IA ejecuta `kb card sync`, recoge tus cambios, reescribe y ordena lo
nuevo, y te pregunta lo que no esté claro. Las reglas que sigue están en el
`AGENTS.md`/`CLAUDE.md` que crea `kb init`; al actualizar Kebel, `kb card sync`
les añade las reglas nuevas.

Para colocar una tarea en su sitio: `kb card add "<título>" --before <id>` (o
`--after`), o `kb card move <id> --before <id>`. Para borrar una:
`kb card remove <id>`. Para empezar la lista de cero: `kb card reset`.

## Versionado

Semántico (`MAJOR.MINOR.PATCH`): MAJOR si algo rompe compatibilidad (formato
de `.kebel/kebel.config.json`, flags de `kb`...), MINOR cuando se completa
una tarea/feature nueva, PATCH para fixes sin funcionalidad nueva. Historial
completo en [`CHANGELOG.md`](CHANGELOG.md).

## Squeezr, integrado por defecto

[Squeezr](https://www.squeezr.es/) es un proxy local que comprime el
contexto de las llamadas a los agentes (system prompt, diffs, salidas de
test...) para ahorrar tokens, sin cambiar el flujo de trabajo.

Kebel trata Squeezr como una **dependencia externa** — no reimplementa su
lógica de compresión — pero su instalación **no es opcional ni un add-on**:
`kb setup` lo detecta, lo instala (`npm i -g squeezr-ai`) y lo configura como
proxy por defecto automáticamente, sin pedir confirmación adicional más allá
de la que ya implica instalar Kebel. Si algún paso falla (permisos, red, SO
no soportado), `kb setup` avisa con el motivo exacto y las instrucciones
manuales de [squeezr.es/docs/installation](https://www.squeezr.es/docs/installation)
— dejando claro que sin Squeezr el consumo de tokens será mayor, pero sin
bloquear el resto del setup.

## Las hormigas

Kebel organiza tus IAs como un hormiguero. La reina eres tú: decides qué se
hace y tienes la última palabra. Cada IA es una hormiga con un trabajo:

- **Hormiga obrera** (`obrera`) — escribe el código, con el test primero.
- **Hormiga portera** (`portera`) — revisa cada cambio antes de que entre;
  nunca revisa lo que ella misma escribió.
- **Hormiga soldado** (`soldado`) — desempata solo cuando la obrera no está de
  acuerdo con un rechazo de la portera (`kb soldado`). Su veredicto se
  obedece, salvo en hallazgos de seguridad: esos nunca se saltan.
  Si no hay soldado (o no responde), la portera y la obrera acuerdan un arreglo
  y te lo explican; tú lo aceptas o lo corriges, también desde el chat de tu IA
  (`kb soldado --corrige "lo que quieres"`). El cambio nunca entra sin arreglo.

Con tres IAs distintas (por ejemplo Claude, Codex y Antigravity) cada hormiga
es una IA. Con menos, la que falta la cubres tú: si solo hay una, Kebel te
enseña un resumen del cambio y te pide que lo apruebes.

## Reportar un error

Si Kebel falla, ejecuta `kb report "<qué pasó>"` (puedes añadir `--command` y
`--error`). Te enseña el reporte sin rutas, emails ni tokens y un enlace de GitHub
ya rellenado para enviarlo; con `--publish` lo envía directamente con tu sesión de
`gh`. Tu IA te lo propondrá cuando vea que un comando `kb` falla. Quien mantiene
Kebel ve lo reportado con `kb issues`.

## Contribuir

Issues y PRs son bienvenidos. Para bugs, abre un issue; para features
nuevas, abre antes una [Discussion](https://github.com/dfosela/kebel/discussions)
en vez de un PR directo. Detalles en [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Estado (MVP v1)

Dentro: CLI (`kb`), setup con Squeezr por defecto, gate de git real,
TDD-first, revisión cruzada, ADRs ligeras en markdown.

Fuera de v1 (a evaluar más adelante): RAG semántico, watch cross-repo,
dashboard de tareas tipo Linear/Jira, integración SonarQube/Semgrep/OSV-Scanner
por defecto.
