import re

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework import serializers

from .models import Empresa, VinculoEmpresa


def normalizar_rut(rut):
    limpio = re.sub(r'[.\s]', '', rut).upper()
    if not re.fullmatch(r'[0-9]{1,8}-?[0-9K]', limpio):
        raise serializers.ValidationError('Ingresa un RUT válido.')
    cuerpo, digito = str(int(limpio[:-1].rstrip('-'))), limpio[-1]
    suma = sum(int(numero) * (2 + indice % 6)
               for indice, numero in enumerate(reversed(cuerpo)))
    esperado = '0123456789K'[(11 - suma % 11) % 11]
    if cuerpo == '0' or digito != esperado:
        raise serializers.ValidationError('El dígito verificador del RUT no coincide.')
    return f'{cuerpo}-{digito}'


def datos_vinculo(usuario):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    if vinculo is None:
        return None
    return {'empresa_id': vinculo.empresa_id, 'empresa': vinculo.empresa.razon_social, 'rut': vinculo.rut}


def validar_vinculo(datos, usuario=None):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    empresa = datos.get('empresa_id', vinculo.empresa if vinculo else None)
    rut = datos.get('rut', vinculo.rut if vinculo else None)
    if empresa is None and rut is None:
        return
    if empresa is None:
        raise serializers.ValidationError({'empresa_id': 'Selecciona la empresa del usuario.'})
    if not rut:
        raise serializers.ValidationError({'rut': 'Ingresa el RUT del usuario.'})
    if 'empresa_id' in datos and not empresa.activa and (
        vinculo is None or empresa.pk != vinculo.empresa_id
    ):
        raise serializers.ValidationError({'empresa_id': 'Selecciona una empresa activa.'})
    if 'empresa_id' in datos or 'rut' in datos:
        existentes = VinculoEmpresa.objects.filter(empresa=empresa, rut=rut)
        if usuario is not None:
            existentes = existentes.exclude(usuario=usuario)
        if existentes.exists():
            raise serializers.ValidationError({'rut': 'El RUT ya está registrado en esta empresa.'})
        datos['empresa_id'] = empresa
        datos['rut'] = rut



def correo_normalizado(correo):
    return (correo or '').strip().lower() or None


def validar_identidad_empresa(datos, usuario=None):
    vinculo = getattr(usuario, 'vinculo_empresa', None)
    empresa = datos.get('empresa_id', vinculo.empresa if vinculo else None)
    correo = correo_normalizado(datos.get('email', usuario.email if usuario else ''))
    if empresa is not None:
        nombre = datos.get('first_name', usuario.first_name if usuario else '')
        if not nombre.strip():
            raise serializers.ValidationError({'first_name': 'Ingresa el nombre del usuario.'})
        if not correo:
            raise serializers.ValidationError({'email': 'Ingresa el correo del usuario.'})
        iguales = VinculoEmpresa.objects.filter(empresa=empresa, correo=correo)
        if usuario is not None:
            iguales = iguales.exclude(usuario=usuario)
        if iguales.exists():
            raise serializers.ValidationError({'email': 'El correo ya está registrado en esta empresa.'})
    elif correo:
        iguales = get_user_model().objects.filter(email__iexact=correo, vinculo_empresa__isnull=True)
        if usuario is not None:
            iguales = iguales.exclude(pk=usuario.pk)
        if iguales.exists():
            raise serializers.ValidationError({'email': 'El correo ya está registrado en una cuenta interna.'})


def guardar_vinculo(usuario, empresa, rut):
    vigente = VinculoEmpresa.objects.filter(usuario=usuario).first()
    correo = correo_normalizado(usuario.email)
    if empresa is None:
        if vigente is None or vigente.correo == correo:
            return
        empresa, rut = vigente.empresa, vigente.rut
    try:
        with transaction.atomic():
            empresa = Empresa.objects.select_for_update().get(pk=empresa.pk)
            if not empresa.activa and (vigente is None or vigente.empresa_id != empresa.pk):
                raise serializers.ValidationError({'empresa_id': 'Selecciona una empresa activa.'})
            vinculo, _ = VinculoEmpresa.objects.update_or_create(
                usuario=usuario, defaults={'empresa': empresa, 'rut': rut, 'correo': correo},
            )
            usuario.vinculo_empresa = vinculo
    except IntegrityError:
        existentes = VinculoEmpresa.objects.filter(empresa=empresa).exclude(usuario=usuario)
        if correo and existentes.filter(correo=correo).exists():
            raise serializers.ValidationError({'email': 'El correo ya está registrado en esta empresa.'})
        if existentes.filter(rut=rut).exists():
            raise serializers.ValidationError({'rut': 'El RUT ya está registrado en esta empresa.'})
        raise
