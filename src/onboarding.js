export function buildOnboardingMessage({ roles }) {
  const label = (provider) => provider ?? '— sin asignar';

  return `
Bienvenido a Kebel. Así funciona en este proyecto:

- hormiga obrera (${label(roles.obrera)}): escribe el código.
- hormiga portera (${label(roles.portera)}): revisa cada cambio antes de que
  entre a la rama base. Sin portera, "kb review --staged" te lo pide a ti.
- hormiga soldado (${label(roles.soldado)}): desempata solo si discrepas de un
  rechazo de la portera ("kb soldado").

Las tareas están en TASKS.md: ahí ves qué se está haciendo y en qué orden, y
puedes añadir las tuyas en "Cola del usuario". Tu IA las ordena y las mantiene
al día con "kb card".

Antes de cada commit: "kb review --staged". Las decisiones de diseño se
guardan con "kb adr add/list", y "kb doctor" da un diagnóstico completo del
setup en cualquier momento.
`;
}
