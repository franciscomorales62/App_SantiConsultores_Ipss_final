import { chromium } from 'playwright'
const URL = 'http://localhost:5180/'
const CLAVE = 'SantiDemo2026!'
const b = await chromium.launch()
const resultados = []
const ok = (paso, cond, extra = '') => { resultados.push(`${cond ? 'OK ' : 'FALLA'} ${paso}${extra ? ' · ' + extra : ''}`) }
async function sesion(correo, rut, clave = CLAVE, elegir = true) {
  const ctx = await b.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true })
  const p = await ctx.newPage()
  p.on('dialog', (d) => d.accept('Planos aprobados'))
  await p.goto(URL)
  await p.getByLabel('Correo').fill(correo)
  await p.getByLabel('Contraseña', { exact: true }).fill(clave)
  await p.getByRole('button', { name: 'Ingresar' }).click()
  // Paso 2: pantalla "¿A qué empresa quieres ingresar?" (cuentas de clientes)
  await p.waitForTimeout(1200)
  if (elegir && await p.getByRole('heading', { name: '¿A qué empresa quieres ingresar?' }).count()) {
    await p.getByRole('group', { name: 'Empresas disponibles' }).getByRole('button').first().click()
  }
  return p
}
const RUT = '76.111.222-8'
try {
  // 1. Login con RUT de empresa y usuarios
  let p = await sesion('gerente@montajes-demo.test', RUT)
  await p.getByRole('link', { name: 'Usuarios' }).click()
  await p.getByText('sergio', { exact: false }).first().waitFor()
  ok('Login admin cliente solo con correo y clave, y lista de usuarios del backend', true)
  await p.getByRole('button', { name: 'Nuevo usuario' }).click()
  await p.getByLabel('Nombre', { exact: true }).fill('Nora Díaz')
  await p.getByLabel('Correo del usuario').fill('nora@montajes-demo.test')
  await p.getByLabel('RUT persona').fill('11111111-1')
  await p.getByLabel('Rol').selectOption('SUPERVISOR')
  await p.getByRole('button', { name: 'Guardar usuario' }).click()
  await p.getByText(/Clave inicial: 1234/).waitFor()
  ok('Crear usuario (queda con clave 1234)', true)
  await p.screenshot({ path: './1_usuarios.png' })
  // 2. Documentos: carga masiva real + descarga
  await p.getByRole('link', { name: 'Documentos' }).click()
  await p.getByRole('button', { name: '⇪ Carga masiva' }).click()
  await p.getByLabel('Carpeta de destino').selectOption({ label: 'Carpeta de ingreso' })
  await p.getByRole('form', { name: 'Carga masiva de documentos' }).getByLabel('Tipo de documento').fill('Contrato')
  await p.getByLabel('Vence el (opcional)').fill('2027-03-31')
  await p.getByLabel('Archivos').setInputFiles(['./contrato.pdf', './otro.pdf', './falso.pdf'])
  await p.getByRole('button', { name: 'Subir archivos' }).click()
  const resumen = await p.getByRole('status', { name: 'Resumen de la carga' }).textContent()
  ok('Carga masiva al backend (2 válidos, 1 rechazado)', /2 de 3/.test(resumen), resumen.slice(0, 120))
  const [descarga] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Descargar contrato' }).click()])
  ok('Descarga protegida con token', descarga.suggestedFilename() === 'contrato.pdf', descarga.suggestedFilename())
  await p.getByRole('button', { name: '+ Nueva carpeta' }).click()
  await p.getByLabel('Departamento de la carpeta').selectOption('OPE')
  await p.getByLabel('Nombre de la carpeta').fill('Planos de obra')
  await p.getByRole('button', { name: 'Crear carpeta' }).click()
  await p.getByText('Carpeta Planos de obra creada').waitFor()
  await p.getByRole('button', { name: 'Renombrar carpeta Planos de obra' }).click()
  await p.getByText('Carpeta renombrada a Planos aprobados').waitFor()
  ok('Crear y renombrar carpeta propia', true)
  await p.screenshot({ path: './2_documentos.png', fullPage: false })
  await p.context().close()

  // 3. Usuario nuevo: 1234 y cambio obligatorio
  p = await sesion('nora@montajes-demo.test', RUT, '1234', false)
  await p.getByRole('heading', { name: '¿A qué empresa quieres ingresar?' }).waitFor()
  ok('Tras autenticarse, pide confirmar la empresa en otra pantalla (también con una sola empresa)', p.url().includes('elegir-empresa'))
  await p.getByRole('group', { name: 'Empresas disponibles' }).getByRole('button').first().click()
  await p.getByRole('form', { name: 'Cambiar contraseña' }).waitFor()
  await p.getByLabel('Contraseña actual').fill('1234')
  await p.getByLabel('Nueva contraseña', { exact: true }).fill('Faena2026Norte')
  await p.getByLabel('Repite la nueva contraseña').fill('Faena2026Norte')
  await p.getByRole('button', { name: 'Guardar contraseña' }).click()
  await p.waitForURL(/#\/tareas/)
  ok('Primer ingreso con 1234 obliga a cambiar la clave', true)
  await p.context().close()
  p = await sesion('nora@montajes-demo.test', RUT, 'Faena2026Norte')
  await p.getByText('Nora Díaz').first().waitFor()
  ok('Ingreso con la clave nueva', true)
  await p.context().close()

  // 4. Supervisor llena el reporte diario (formato del backend)
  p = await sesion('supervisor@montajes-demo.test', RUT)
  await p.getByRole('heading').first().waitFor()
  await p.screenshot({ path: './3_tareas.png' })
  ok('Tareas del supervisor cargan formatos del backend', await p.getByText(/Reporte diario/).count() > 0)
  await p.context().close()

  // 5. Revisor deja observación
  p = await sesion('revisor@montajes-demo.test', RUT)
  await p.getByRole('link', { name: 'Documentos' }).click()
  await p.getByRole('button', { name: 'Observar contrato' }).click()
  await p.getByLabel('Observación').fill('Falta firma del trabajador')
  await p.getByLabel('Actualizar hasta (opcional)').fill('2026-12-15')
  await p.getByRole('button', { name: 'Guardar observación' }).click()
  await p.getByText('Actualizar hasta 2026-12-15').waitFor()
  ok('Revisor guarda observación en el backend', true)
  await p.context().close()

  // 6. Super administrador
  p = await sesion('admin@santi-demo.test', '')
  await p.getByRole('link', { name: 'Clientes' }).click()
  await p.getByText('Montajes Atacama Demo SpA').first().waitFor()
  ok('Super administrador ve empresas del backend', true)
  await p.getByRole('link', { name: 'Formatos' }).click()
  await p.getByText('SC-PRP-CHA-01').first().waitFor()
  ok('Lista de formatos de la pauta desde el backend', true)
  await p.screenshot({ path: './4_formatos.png' })
  await p.context().close()

  // 6b. Persona en dos empresas: elige al entrar y cambia desde el menú
  p = await sesion('prevencion@montajes-demo.test', '', CLAVE, false)
  await p.getByRole('group', { name: 'Empresas disponibles' }).waitFor()
  const nombres = await p.getByRole('group', { name: 'Empresas disponibles' }).getByRole('button').allTextContents()
  ok('Con cuenta en 2 empresas, tras autenticarse pide elegir en otra pantalla', nombres.length === 2 && p.url().includes('elegir-empresa'), nombres.join(' | '))
  await p.getByRole('button', { name: /Servicios Industriales Norte/ }).click()
  const selector = p.getByRole('combobox', { name: 'Cambiar empresa' })
  await selector.waitFor()
  await selector.selectOption({ label: 'Montajes Atacama Demo SpA' })
  await p.waitForTimeout(1500)
  ok('Cambia de empresa desde el menú sin reingresar la clave', (await selector.inputValue()) === '76111222-8', await selector.inputValue())
  await p.screenshot({ path: './7_cambiar_empresa.png' })
  await p.context().close()

  // 7. Bloqueo tras 5 intentos
  for (let i = 0; i < 5; i++) { const q = await sesion('trabajador@montajes-demo.test', RUT, 'mala'); await q.getByRole('alert').waitFor(); await q.context().close() }
  p = await sesion('trabajador@montajes-demo.test', RUT)
  const alerta = await p.getByRole('alert').textContent()
  ok('Bloqueo tras 5 intentos (aun con la clave correcta)', /bloquead|incorrect|no válidas/i.test(alerta), alerta)
  await p.context().close()
} catch (e) {
  resultados.push('ERROR ' + e.message.split('\n')[0])
  for (const ctx of b.contexts()) for (const pg of ctx.pages()) { await pg.screenshot({ path: './error.png' }); resultados.push('  url ' + pg.url()) }
}
console.log(resultados.join('\n'))
await b.close()
