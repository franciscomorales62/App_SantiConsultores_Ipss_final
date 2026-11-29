# Roles de la pauta de configuración de Santi Consultores (SC-PAU-APP-01).
SUPER_ADMIN = 'Super administrador'
GERENTE = 'Administrador del cliente'
SUPERVISOR = 'Supervisor'
PREVENCIONISTA = 'Prevencionista'
TRABAJADOR = 'Trabajador'
REVISOR = 'Revisor'
ROLES_DELEGABLES = (SUPERVISOR, PREVENCIONISTA, TRABAJADOR, REVISOR)
ROLES_CLIENTE = (GERENTE, *ROLES_DELEGABLES)
ROLES = (SUPER_ADMIN, *ROLES_CLIENTE)


def es_administrador_santi(usuario):
    return usuario.is_authenticated and usuario.is_active and (
        usuario.is_superuser or usuario.groups.filter(name=SUPER_ADMIN).exists()
    )


def empresa_gerente(usuario):
    if not usuario.is_authenticated or not usuario.is_active:
        return None
    if not usuario.groups.filter(name=GERENTE).exists():
        return None
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    if vinculo and vinculo.empresa.activa:
        return vinculo.empresa
    return None


def gerente_puede_editar(solicitante, objetivo, empresa):
    if solicitante.pk == objetivo.pk or objetivo.is_superuser or objetivo.is_staff:
        return False
    vinculo = getattr(objetivo, 'vinculo_empresa', None)
    if vinculo is None or vinculo.empresa_id != empresa.pk:
        return False
    grupos = {grupo.name for grupo in objetivo.groups.all()}
    return grupos.issubset(set(ROLES_DELEGABLES))


def roles_asignables(solicitante):
    if es_administrador_santi(solicitante):
        return (SUPER_ADMIN, *ROLES_CLIENTE) if solicitante.is_superuser else ROLES_CLIENTE
    if empresa_gerente(solicitante):
        return ROLES_DELEGABLES
    return ()


def usuarios_visibles(usuarios, solicitante):
    if es_administrador_santi(solicitante):
        return usuarios
    empresa = empresa_gerente(solicitante)
    if empresa is None:
        return usuarios.none()
    return usuarios.filter(
        vinculo_empresa__empresa_id=empresa.pk,
        is_superuser=False,
        is_staff=False,
    ).exclude(groups__name=SUPER_ADMIN)
