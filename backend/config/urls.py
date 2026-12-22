from rest_framework_simplejwt.views import TokenRefreshView
from usuarios.acceso_correo import AccesoCorreoView
from usuarios.sesion import SesionView
from usuarios.cierre_sesion import CerrarSesionView
from usuarios.recuperacion_clave import (
    SolicitarRecuperacionView, CambiarClaveView, VerificarRecuperacionView,
)
"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import path, include
from .views import health

from usuarios.estructura_documental import (
    DocumentosCargaMasivaView,
    DocumentoDescargaView,
)

urlpatterns = [
    path(
        'api/empresas/<int:empresa_id>/'
        'departamentos/<int:departamento_id>/'
        'carpetas/<int:carpeta_id>/'
        'documentos/carga-masiva/',
        DocumentosCargaMasivaView.as_view(),
        name='documentos-carga-masiva',
    ),

    path('api/usuarios/', include('usuarios.urls')),
    path(
        'api/auth/login/',
        AccesoCorreoView.as_view(),
        name='token_obtain_pair'
    ),
    path(
        'api/auth/refresh/',
        TokenRefreshView.as_view(),
        name='token_refresh'
    ),
    path('api/health/', health, name='health'),
    path('admin/', admin.site.urls),
]


from django.urls import path as ruta_empresa
from usuarios.empresas import EmpresaDetalleView, EmpresasView

urlpatterns += [
    ruta_empresa('api/empresas/', EmpresasView.as_view(), name='empresas'),
    ruta_empresa('api/empresas/<int:pk>/', EmpresaDetalleView.as_view(), name='detalle-empresa'),
]

urlpatterns += [
    ruta_empresa('api/auth/recuperar/', SolicitarRecuperacionView.as_view(), name='solicitar-recuperacion'),
    ruta_empresa('api/auth/restablecer/', CambiarClaveView.as_view(), name='restablecer-clave'),
    ruta_empresa('api/auth/verificar-restablecimiento/', VerificarRecuperacionView.as_view(),
                 name='verificar-restablecimiento'),
]

urlpatterns += [ruta_empresa('api/auth/sesion/', SesionView.as_view(), name='sesion')]
urlpatterns += [ruta_empresa('api/auth/logout/', CerrarSesionView.as_view(), name='logout')]


from usuarios.estructura_documental import (
    CarpetasView, CarpetaDetalleView, DepartamentosView, DocumentosCarpetaView,
)

urlpatterns += [
    ruta_empresa('api/empresas/<int:empresa_id>/departamentos/', DepartamentosView.as_view(),
                 name='departamentos-empresa'),
    ruta_empresa('api/empresas/<int:empresa_id>/departamentos/<int:departamento_id>/carpetas/',
                 CarpetasView.as_view(), name='carpetas-departamento'),
    ruta_empresa('api/empresas/<int:empresa_id>/departamentos/<int:departamento_id>/carpetas/<int:pk>/',
                 CarpetaDetalleView.as_view(), name='carpeta-detalle'),
]

urlpatterns += [
    ruta_empresa(
        'api/empresas/<int:empresa_id>/departamentos/<int:departamento_id>/'
        'carpetas/<int:carpeta_id>/documentos/',
        DocumentosCarpetaView.as_view(), name='documentos-carpeta',
    ),
]

urlpatterns += [
    ruta_empresa(
        'api/empresas/<int:empresa_id>/'
        'departamentos/<int:departamento_id>/'
        'carpetas/<int:carpeta_id>/'
        'documentos/<int:documento_id>/descargar/',
        DocumentoDescargaView.as_view(),
        name='documento-descarga',
    ),
]

from usuarios.clave_inicial import CambiarClaveView as CambiarClaveInicialView

urlpatterns += [ruta_empresa('api/auth/cambiar-clave/', CambiarClaveInicialView.as_view(), name='cambiar-clave')]

# Plataforma de terreno (contrato frontend–backend v2.0): app operacion.
from operacion import api as op

urlpatterns += [
    ruta_empresa('api/servicios/', op.ServiciosView.as_view(), name='servicios'),
    ruta_empresa('api/servicios/<int:pk>/', op.ServicioDetalleView.as_view(), name='servicio'),
    ruta_empresa('api/servicios/<int:pk>/supervisores/', op.ServicioSupervisoresView.as_view(), name='servicio-supervisores'),
    ruta_empresa('api/trabajadores/', op.TrabajadoresView.as_view(), name='trabajadores'),
    ruta_empresa('api/trabajadores/<int:pk>/', op.TrabajadorDetalleView.as_view(), name='trabajador'),
    ruta_empresa('api/carpetas/', op.CarpetasView.as_view(), name='carpetas'),
    ruta_empresa('api/carpetas/<int:pk>/', op.CarpetaDetalleView.as_view(), name='carpeta'),
    ruta_empresa('api/documentos/', op.DocumentosView.as_view(), name='documentos'),
    ruta_empresa('api/documentos/carga-masiva/', op.CargaMasivaView.as_view(), name='documentos-carga-masiva-plana'),
    ruta_empresa('api/documentos/<int:pk>/observaciones/', op.ObservacionesView.as_view(), name='observaciones'),
    ruta_empresa('api/documentos/<int:pk>/validacion/', op.ValidacionDocumentoView.as_view(), name='documento-validacion'),
    ruta_empresa('api/documentos/<int:pk>/historial/', op.HistorialDocumentoView.as_view(), name='documento-historial'),
    ruta_empresa('api/trabajadores/<int:pk>/requeridos/', op.TrabajadorRequeridosView.as_view(), name='trabajador-requeridos'),
    ruta_empresa('api/servicios/<int:pk>/requeridos/', op.ServicioRequeridosView.as_view(), name='servicio-requeridos'),
    ruta_empresa('api/documentos/<int:pk>/descargar/', op.DescargaView.as_view(), name='documento-descargar'),
    ruta_empresa('api/documentos/<int:pk>/verificar/', op.DocumentoVerificacionView.as_view(), name='documento-verificar'),
    ruta_empresa('api/formatos/', op.FormatosView.as_view(), name='formatos'),
    ruta_empresa('api/formatos/<int:pk>/', op.FormatoDetalleView.as_view(), name='formato'),
    ruta_empresa('api/formatos/<int:pk>/versiones/', op.VersionesView.as_view(), name='formato-versiones'),
    ruta_empresa('api/formatos/<int:pk>/estado/', op.EstadoFormatoView.as_view(), name='formato-estado'),
    ruta_empresa('api/registros/', op.RegistrosView.as_view(), name='registros'),
    ruta_empresa('api/registros/<int:pk>/', op.RegistroDetalleView.as_view(), name='registro-detalle'),
    ruta_empresa('api/registros/<int:pk>/validacion/', op.ValidacionRegistroView.as_view(), name='registro-validacion'),
]

from usuarios.sesion import YoView

urlpatterns += [ruta_empresa('api/auth/yo/', YoView.as_view(), name='yo')]

from usuarios.acceso_correo import CambiarEmpresaView

urlpatterns += [ruta_empresa('api/auth/cambiar-empresa/', CambiarEmpresaView.as_view(), name='cambiar-empresa')]

from operacion import api_ea3 as ea3  # noqa: E402
from operacion import api_firmas as firmas  # noqa: E402

urlpatterns += [
    ruta_empresa('api/requisitos/', ea3.RequisitosView.as_view(), name='requisitos'),
    ruta_empresa('api/requisitos/<int:pk>/', ea3.RequisitoDetalleView.as_view(), name='requisito'),
    ruta_empresa('api/alertas/', ea3.AlertasView.as_view(), name='alertas'),
    ruta_empresa('api/cumplimiento/', ea3.CumplimientoView.as_view(), name='cumplimiento'),
    ruta_empresa('api/tipos-documento/', ea3.TiposDocumentoView.as_view(), name='tipos-documento'),
    ruta_empresa('api/tipos-documento/<int:pk>/', ea3.TipoDocumentoDetalleView.as_view(), name='tipo-documento'),
    ruta_empresa('api/bitacora/', ea3.BitacoraView.as_view(), name='bitacora'),
    ruta_empresa('api/tareas-programadas/', ea3.TareasProgramadasView.as_view(), name='tareas-programadas'),
    ruta_empresa('api/tareas-programadas/<int:pk>/', ea3.TareaProgramadaDetalleView.as_view(), name='tarea-programada'),
    ruta_empresa('api/registros/<int:pk>/pdf/', __import__('operacion.api', fromlist=['x']).RegistroPdfView.as_view(), name='registro-pdf'),
    ruta_empresa('api/registros/<int:pk>/verificar/', __import__('operacion.api', fromlist=['x']).RegistroVerificacionView.as_view(),
                 name='registro-verificar'),
    ruta_empresa('api/calendario/', ea3.CalendarioView.as_view(), name='calendario'),
    # HR-18: solicitudes de firma a distancia (RF_10 CA1, CA2 y CA5).
    ruta_empresa('api/documentos/<int:pk>/solicitudes-firma/', firmas.SolicitudesDocumentoView.as_view(),
                 name='documento-solicitudes-firma'),
    ruta_empresa('api/documentos/<int:pk>/firmantes-posibles/', firmas.FirmantesPosiblesView.as_view(),
                 name='documento-firmantes-posibles'),
    ruta_empresa('api/solicitudes-firma/', firmas.SolicitudesEnviadasView.as_view(), name='solicitudes-firma'),
    ruta_empresa('api/solicitudes-firma/<int:pk>/firmar/', firmas.FirmarSolicitudView.as_view(), name='solicitud-firmar'),
    ruta_empresa('api/solicitudes-firma/<int:pk>/rechazar/', firmas.RechazarSolicitudView.as_view(),
                 name='solicitud-rechazar'),
    ruta_empresa('api/solicitudes-firma/<int:pk>/anular/', firmas.AnularSolicitudView.as_view(), name='solicitud-anular'),
    ruta_empresa('api/solicitudes-firma/<int:pk>/constancia/', firmas.ConstanciaView.as_view(),
                 name='solicitud-constancia'),
    ruta_empresa('api/por-firmar/', firmas.PorFirmarView.as_view(), name='por-firmar'),
    # HR-14: avisos dentro de la app.
    ruta_empresa('api/notificaciones/', __import__('operacion.api', fromlist=['x']).NotificacionesView.as_view(),
                 name='notificaciones'),
    ruta_empresa('api/notificaciones/<int:pk>/leida/',
                 __import__('operacion.api', fromlist=['x']).NotificacionLeidaView.as_view(), name='notificacion-leida'),
]

# RF_09: capacitaciones y reinducciones con evaluación.
from operacion import api_capacitaciones as cap, api_negativas as neg  # noqa: E402

urlpatterns += [
    ruta_empresa('api/capacitaciones/', cap.CapacitacionesView.as_view(), name='capacitaciones'),
    ruta_empresa('api/capacitaciones/<int:pk>/', cap.CapacitacionDetalleView.as_view(), name='capacitacion'),
    # HR-38: realización en terreno, prueba desde la cuenta del trabajador y reinducciones pendientes.
    ruta_empresa('api/realizaciones-capacitacion/', cap.RealizacionesView.as_view(), name='realizaciones-capacitacion'),
    ruta_empresa('api/reinducciones-pendientes/', cap.ReinduccionesView.as_view(), name='reinducciones-pendientes'),
    # RF_15 (HR-40): negativa a realizar una tarea.
    ruta_empresa('api/negativas/', neg.NegativasView.as_view(), name='negativas'),
    ruta_empresa('api/negativas/opciones/', neg.OpcionesNegativaView.as_view(), name='opciones-negativa'),
    ruta_empresa('api/negativas/<int:pk>/resolucion/', neg.ResolverNegativaView.as_view(), name='resolver-negativa'),
    ruta_empresa('api/negativas/<int:pk>/firmar/', neg.FirmarNegativaView.as_view(), name='firmar-negativa'),
    ruta_empresa('api/mis-capacitaciones/', cap.MisCapacitacionesView.as_view(), name='mis-capacitaciones'),
    ruta_empresa('api/mis-capacitaciones/<int:pk>/responder/', cap.ResponderPruebaView.as_view(), name='responder-prueba'),
]
