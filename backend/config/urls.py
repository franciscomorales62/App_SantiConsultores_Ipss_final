from rest_framework_simplejwt.views import TokenRefreshView
from usuarios.acceso_correo import AccesoCorreoView
from usuarios.sesion import SesionView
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
