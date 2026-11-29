from django.urls import path

from .perfil_profesional import PerfilProfesionalView

from .views import (
    ListaUsuariosView,
    ContextoUsuariosView,
    DetalleUsuarioView,
)

urlpatterns = [
    path('contexto/', ContextoUsuariosView.as_view(), name='contexto-usuarios'),
    path(
        '',
        ListaUsuariosView.as_view(),
        name='lista-usuarios'
    ),
    path(
        '<int:pk>/',
        DetalleUsuarioView.as_view(),
        name='detalle-usuario'
    ),
]

urlpatterns.append(path(
    '<int:pk>/perfil-profesional/',
    PerfilProfesionalView.as_view(),
    name='perfil-profesional',
))
