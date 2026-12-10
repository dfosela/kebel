# Instala Kebel y déjalo listo

Eres un asistente de IA y tu usuario te ha pedido que instales Kebel en su proyecto y lo
dejes funcionando. Sigue estos pasos en orden. Habla con tu usuario en su idioma y con
palabras sencillas: puede no ser programador.

Reglas mientras lo haces:

- Iniciar sesión en una IA lo hace siempre tu usuario, en su propia terminal: dale el
  comando exacto y espera a que te diga que ha terminado.
- Que tu usuario haga lo mínimo: propón el reparto de roles y aplícalo; solo cámbialo
  si él lo pide. Lo único que no puedes hacer por él es iniciar sesión.
- No uses `sudo` ni permisos de administrador sin preguntarle antes.
- Si un paso falla, explícale qué ha pasado y qué hacer. No te lo saltes.

## 1. Comprueba los requisitos

Ejecuta `node --version` y `git --version`.

- Node tiene que ser 22.12 o superior. Si falta o es más antiguo, dile que lo instale
  desde https://nodejs.org (versión LTS) y que te avise. No sigas hasta entonces.
- Si falta git, dile que lo instale desde https://git-scm.com y que te avise.

## 2. Instala Kebel

```
npm install -g kebel-code@latest
kb --version
```

Si npm falla por permisos (`EACCES`), explícaselo y pregúntale cómo quiere seguir.

## 3. Ve a la carpeta del proyecto

Kebel se configura por proyecto. Si no está claro en qué carpeta trabajar, pregúntaselo.
Si es un proyecto nuevo, crea la carpeta con el nombre que te diga y entra en ella.

## 4. Configura Kebel

Ejecuta `kb init`. Crea el repositorio git si no existe, detecta qué IAs tiene tu usuario
y con sesión iniciada (Claude, ChatGPT/Codex, Antigravity, Gemini) e instala el control
de commits. Como lo lanzas tú y no una persona, te dice qué IAs faltan, con su comando.

1. Enséñale qué IAs están listas y cuáles faltan.
2. Explícale que Kebel funciona como un hormiguero en el que él es la reina, y que va
   mejor con tres IAs, una por hormiga: la hormiga obrera programa, la hormiga portera
   revisa cada cambio y la hormiga soldado desempata si no se ponen de acuerdo. Con una
   sola también funciona: entonces la revisión la aprueba él, después de que pasen los
   tests.
3. Si le faltan IAs para llegar a tres, dale el comando de las que no tiene y espera a
   que te diga que ya ha iniciado sesión:
   - Claude: `npm install -g @anthropic-ai/claude-code` y luego `claude auth login`
   - ChatGPT/Codex: `npm install -g @openai/codex` y luego `codex login`
   - Antigravity: en Windows, `irm https://antigravity.google/cli/install.ps1 | iex` en
     PowerShell (en Mac o Linux, desde https://antigravity.google); luego `agy login`
   - No le propongas Gemini CLI: en diciembre de 2026, con cuentas personales de Google,
     responde "This client is no longer supported for Gemini Code Assist for
     individuals". Si ya lo usa y le funciona (por ejemplo, con una cuenta de empresa),
     sirve.
4. Propón el reparto (con Claude, Codex y Antigravity: `obrera=claude`,
   `portera=codex`, `soldado=agy`) y aplícalo con el comando de abajo. Si quiere otro
   reparto, cambia las IAs en ese mismo comando; puede repetirlo cuando quiera:

```
kb init --reconfigure --roles obrera=<ia>,portera=<ia>,soldado=<ia>
```

## 5. Comprueba que todo está bien

Ejecuta `kb doctor`. Todo tiene que salir bien. Si algo falla, resuélvelo con tu usuario
y vuelve a ejecutarlo.

## 6. Explícale cómo se trabaja

Cuéntaselo en pocas líneas:

- Te pide lo que quiere en el chat, con sus palabras.
- Tú lo divides en tareas, que aparecen en `TASKS.md`. Ahí ve el orden y puede escribir
  lo que quiera en "Cola del usuario".
- Antes de cada commit, otra IA revisa el cambio (`kb review --staged`). Sin su
  aprobación, el commit no entra.
- Si Kebel falla, se lo dices y le propones reportarlo con `kb report`.

Desde ahora sigue las reglas que `kb init` ha dejado en `AGENTS.md`/`CLAUDE.md`.
Termina preguntándole qué quiere hacer primero.
