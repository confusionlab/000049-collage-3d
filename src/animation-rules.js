// Authoring vocabulary shared by transition forms, the graph and summaries.
export function transitionMode(transition, parameters) {
  if (transition.event !== 'always') return transition.event;
  if (transition.conditions.length) {
    const condition = transition.conditions[0];
    return transition.conditions.length === 1 && parameters.find(p => p.id === condition.parameter)?.type === 'trigger' ? 'trigger' : 'condition';
  }
  return transition.exitTime === null ? 'immediate' : 'finish';
}
export function configureTransition(transition, mode, parameter) {
  if (['trigger', 'condition'].includes(mode) && !parameter) throw new Error('Choose a variable first.');
  transition.event = ['trigger', 'condition', 'finish', 'immediate'].includes(mode) ? 'always' : mode;
  transition.exitTime = mode === 'finish' ? 1 : null;
  transition.conditions = parameter && ['trigger', 'condition'].includes(mode) ? [{parameter: parameter.id, operator: parameter.type === 'trigger' ? 'fired' : '==', value: ['trigger', 'boolean'].includes(parameter.type) ? true : 0}] : [];
}
export function conditionText(condition, parameters) {
  const parameter = parameters.find(p => p.id === condition.parameter);
  if (parameter?.type === 'trigger') return `On ${parameter.name}`;
  if (parameter?.type === 'boolean') return `${parameter.name} is ${(condition.operator === '!=' ? !condition.value : condition.value) ? 'on' : 'off'}`;
  return `${parameter?.name || 'Missing variable'} ${condition.operator} ${condition.value}`;
}
export function transitionText(transition, parameters) {
  const parts = transition.conditions.map(c => conditionText(c, parameters));
  if (transition.event !== 'always') parts.unshift({interact:'On click', 'proximity.enter':'When nearby', 'proximity.exit':'When leaving', timer:`After ${transition.delay}s`, signal:`On “${transition.signal}”`, 'state.entered':'On entry', 'animation.finished':'When media ends'}[transition.event] || transition.event);
  if (transition.exitTime !== null) parts.push(transition.exitTime === 1 ? 'After animation ends' : `At ${Math.round(transition.exitTime * 100)}%`);
  return parts.join(' · ') || 'Immediately';
}
export function newParameter(parameters, type, base = type === 'trigger' ? 'Trigger' : 'Variable') {
  let name = base, index = 2;
  while (parameters.some(p => p.name === name)) name = `${base} ${index++}`;
  const parameter = {id: crypto.randomUUID(), name, type, default: ['trigger', 'boolean'].includes(type) ? false : 0};
  parameters.push(parameter);
  return parameter;
}
