// Tema claro ou escuro. A página segue o dispositivo até o Bahia API Hub, que exibe
// este módulo em um iframe, enviar o tema dele. Depois disso, vale o tema do Hub.
// É um script comum, no <head>, para aplicar o tema antes de a página aparecer
// e para já estar ouvindo quando o Hub enviar a primeira mensagem.
const deviceTheme = window.matchMedia('(prefers-color-scheme: dark)')
let hubTheme = null

function applyTheme() {
  const dark = hubTheme ? hubTheme === 'dark' : deviceTheme.matches
  document.documentElement.classList.toggle('dark', dark)
}

applyTheme()
deviceTheme.addEventListener('change', applyTheme)

// As mesmas origens precisam estar em frame-ancestors (lib/headers.js e configure.swift).
window.addEventListener('message', (event) => {
  const allowed = ['https://bahia-hub.vercel.app', 'http://localhost:5173']
  if (!allowed.includes(event.origin)) return
  if (event.data?.type === 'bahia-hub:theme') {
    hubTheme = event.data.theme === 'dark' ? 'dark' : 'light'
    applyTheme()
  }
})
