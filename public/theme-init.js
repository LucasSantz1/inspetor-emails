// Aplica o modo (claro/escuro) e as cores do tema antes da renderização, para evitar "flash".
try {
  var pref = localStorage.getItem('inspetor:tema');
  var dark =
    pref === 'escuro' ||
    ((!pref || pref === 'sistema') && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.classList.add('dark');
  var cached = JSON.parse(localStorage.getItem('inspetor:aparencia:css') || 'null');
  var vars = cached && cached[dark ? 'dark' : 'light'];
  if (vars) {
    for (var name in vars) {
      // Só variáveis do tema (--algo) com valores simples: nada de código.
      if (
        /^--[a-z-]+$/.test(name) &&
        typeof vars[name] === 'string' &&
        !/[;{}<>\\]|url\(|expression\(|@import/i.test(vars[name])
      )
        document.documentElement.style.setProperty(name, vars[name]);
    }
  }
} catch (e) {
  /* armazenamento indisponível: usa o tema padrão */
}
