export function installImeGuard() {
  const handler = (e: KeyboardEvent) => {
    if (e.keyCode === 229 || e.key === 'Process') {
      e.stopPropagation();
    }
  };
  document.addEventListener('keydown', handler, true);
}
