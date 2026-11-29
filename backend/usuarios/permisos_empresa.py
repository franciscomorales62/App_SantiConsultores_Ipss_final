GERENTE = 'Gerente PYME'
ROLES_DELEGABLES = ('Encargado RRHH', 'Prevencionista', 'Supervisor de faena', 'Trabajador')
ROLES_CLIENTE = (GERENTE, *ROLES_DELEGABLES)


def es_administrador_santi(usuario):
    return usuario.is_authenticated and usuario.is_active and (
        usuario.is_superuser or usuario.groups.filter(name='Administrador').exists()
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
    return grupos.issubset({*ROLES_DELEGABLES, 'Usuario'})


def roles_asignables(solicitante):
    if es_administrador_santi(solicitante):
        roles = ('Profesional', 'Usuario', *ROLES_CLIENTE)
        return ('Administrador', *roles) if solicitante.is_superuser else roles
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
    ).exclude(groups__name='Administrador')
