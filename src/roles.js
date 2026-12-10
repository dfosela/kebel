// Kebel's three AI roles, named after ant castes. The person is the queen.
export const ROLES = ['obrera', 'portera', 'soldado'];

// The full name, for text a person reads (commands use the short one).
export const ROLE_LABELS = { obrera: 'hormiga obrera', portera: 'hormiga portera', soldado: 'hormiga soldado' };

// Names used before 0.8.0, still accepted so existing projects keep working.
export const LEGACY_ROLE_NAMES = { coder: 'obrera', reviewer: 'portera', solomon: 'soldado' };

const roleFor = (name) => (Object.hasOwn(LEGACY_ROLE_NAMES, name) ? LEGACY_ROLE_NAMES[name] : name);

export const unknownRoleNames = (roles = {}) => Object.keys(roles).filter((name) => !ROLES.includes(roleFor(name)));

export const describeUnknownRoles = (names) =>
  `${names.length === 1 ? 'Rol desconocido' : 'Roles desconocidos'}: ${names.map((n) => `"${n}"`).join(', ')}. ` +
  `Los roles válidos son: ${ROLES.join(', ')}.`;

// Never drops a role: an unknown name throws (resolveUnknownRoles reports it from the raw file first).
export function normalizeRoles(roles = {}) {
  const unknown = unknownRoleNames(roles);
  if (unknown.length > 0) throw new Error(`Configuración de Kebel: ${describeUnknownRoles(unknown)}`);
  const normalized = {};
  for (const [name, provider] of Object.entries(roles)) {
    const role = roleFor(name);
    // A config with both spellings keeps the new one.
    if (!(role in normalized) || role === name) normalized[role] = provider;
  }
  return normalized;
}
