import { chromium } from 'playwright'
const URL = 'http://localhost:5180/', CLAVE = 'SantiDemo2026!', RUT = '76.111.222-8'
const b = await chromium.launch()
const res = []
async function sesion(correo) {
  const p = await (await b.newContext({ viewport: { width: 1300, height: 950 } })).newPage()
  p.on('response', async (r) => { if (r.url().includes('/api/') && r.status() >= 400) res.push(`  api ${r.status()} ${r.url()} ${(await r.text()).slice(0, 200)}`) })
  await p.goto(URL)
  await p.getByLabel('Correo').fill(correo)
  await p.getByLabel('Contraseña', { exact: true }).fill(CLAVE); await p.getByRole('button', { name: 'Ingresar' }).click()
  await p.getByRole('heading', { name: '¿A qué empresa quieres ingresar?' }).waitFor()
  await p.getByRole('group', { name: 'Empresas disponibles' }).getByRole('button').first().click()
  return p
}
async function firmar(p, contenedor) {
  await contenedor.getByRole('button', { name: /Firmar/ }).click()
  const canvas = p.locator('canvas').last()
  const caja = await canvas.boundingBox()
  await p.mouse.move(caja.x + 20, caja.y + 30); await p.mouse.down()
  await p.mouse.move(caja.x + 120, caja.y + 60, { steps: 8 }); await p.mouse.move(caja.x + 200, caja.y + 20, { steps: 8 }); await p.mouse.up()
  await contenedor.getByRole('button', { name: 'Aceptar firma' }).click()
}
try {
  let p = await sesion('supervisor@montajes-demo.test')
  await p.getByRole('link', { name: /Charla diaria de 5 minutos/ }).click()
  await p.getByLabel(/^Tema/).selectOption('Uso de EPP')
  await p.getByRole('button', { name: '+ Agregar fila' }).click()
  const opcion = await p.getByLabel('Trabajador 1').locator('option').nth(1).getAttribute('value')
  await p.getByLabel('Trabajador 1').selectOption(opcion)
  await firmar(p, p.locator('.tabla-fila').first())
  await p.getByLabel('Subir foto: Foto grupal de la charla').setInputFiles('./foto.png')
  await firmar(p, p.locator('fieldset', { hasText: 'Firma del supervisor' }))
  await p.getByRole('button', { name: 'Enviar registro' }).click()
  await p.getByRole('status').filter({ hasText: 'Sergio Supervisor' }).waitFor()
  res.push('OK  Supervisor llena la charla diaria (firma, foto, nómina del backend) y la envía')
  await p.screenshot({ path: './5_registro_enviado.png' })
  await p.context().close()

  p = await sesion('prevencion@montajes-demo.test')
  await p.getByRole('link', { name: 'Registros' }).click()
  await p.getByRole('button', { name: 'Aprobar' }).first().click()
  await p.getByText(/Aprobado/i).first().waitFor()
  res.push('OK  Prevencionista aprueba el registro en el backend')
  await p.getByRole('link', { name: 'Documentos' }).click()
  await p.getByText('SC-PRP-CHA-01 · Charla diaria de 5 minutos').first().waitFor()
  res.push('OK  El registro aparece como documento en su carpeta')
  await p.screenshot({ path: './6_documento_registro.png' })
  await p.context().close()
} catch (e) { res.push('ERROR ' + e.message.split('\n')[0]) }
console.log(res.join('\n')); await b.close()
