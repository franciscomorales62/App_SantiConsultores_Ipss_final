/**
 * Ilustración animada del login: los cuatro departamentos conectados al nodo central
 * de SantiApp. Las líneas se dibujan al cargar y unos pulsos recorren cada conexión,
 * representando documentos que fluyen hacia el expediente.
 */
const NODOS = [
  { id: 'prp', x: 90, y: 90, cod: 'PRP', sub: 'Charla · AST' },
  { id: 'rrhh', x: 430, y: 70, cod: 'RRHH', sub: 'Asistencia' },
  { id: 'ope', x: 70, y: 330, cod: 'OPE', sub: 'Reporte diario' },
  { id: 'adm', x: 450, y: 320, cod: 'ADM', sub: 'Acreditación' },
]
const HUB = { x: 260, y: 205 }

function ruta(x: number, y: number) {
  // Codo en ángulo recto: horizontal hasta el centro y luego vertical.
  return `M${x} ${y} H${HUB.x} V${HUB.y}`
}

export function RedDocumental() {
  return (
    <svg className="red" viewBox="0 0 540 420" role="img" aria-label="Departamentos conectados a SantiApp">
      <defs>
        <radialGradient id="halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      {NODOS.map((n, i) => (
        <g key={n.id}>
          <path className="link" d={ruta(n.x, n.y)} style={{ animationDelay: `${150 + i * 120}ms` }} />
          <path className="link-pulso" d={ruta(n.x, n.y)} style={{ animationDelay: `${1.2 + i * 1.3}s` }} />
        </g>
      ))}

      <circle className="halo" cx={HUB.x} cy={HUB.y} r="90" fill="url(#halo)" />
      {/* La posición va en el <g> externo; la animación en el interno, para que no se pisen. */}
      <g transform={`translate(${HUB.x - 44} ${HUB.y - 44})`}>
        <g className="nodo hub" style={{ animationDelay: '700ms' }}>
          <rect width="88" height="88" rx="18" />
          <text x="44" y="42" className="hub-cod" textAnchor="middle">SANTI</text>
          <text x="44" y="60" className="hub-sub" textAnchor="middle">APP</text>
        </g>
      </g>

      {NODOS.map((n, i) => (
        <g key={n.id} transform={`translate(${n.x - 40} ${n.y - 26})`}>
          <g className="nodo" style={{ animationDelay: `${450 + i * 90}ms` }}>
            <rect width="80" height="52" rx="12" />
            <text x="40" y="24" className="nodo-cod" textAnchor="middle">{n.cod}</text>
            <text x="40" y="40" className="nodo-sub" textAnchor="middle">{n.sub}</text>
          </g>
        </g>
      ))}
    </svg>
  )
}
