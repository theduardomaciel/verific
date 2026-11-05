# Certificados — o que é armazenado e por quê

**Para participantes:** o que aparece no seu certificado e na página pública de verificação.

## O que o certificado contém

Ao emitir um certificado, gravamos um **snapshot imutável** — uma fotografia dos dados naquele momento:

- **Nome por evento** (`participants.display_name`, com fallback para o nome da conta): é o nome que aparece no certificado. Você pode corrigi-lo antes do arquivamento do evento quando o organizador permite; depois disso, só a organização corrige via reemissão.
- **Carga horária em minutos**: soma das atividades assistidas + crédito de recepção, conforme a regra do evento.
- **Função** (participante, monitor, palestrante ou termo por tipo de atividade) e, em certificados por atividade, **título, tipo, data e duração** da atividade.
- **Valores do formulário de inscrição usados no modelo** (por exemplo, curso ou instituição, se o modelo citar `{{curso}}`). Só os campos que o modelo usa são copiados; edições posteriores na inscrição não alteram certificados já emitidos.
- **Dados do evento**: nome, período, instituição emissora, edição, sigla e modalidade.
- **Código de verificação** (único) e data de emissão.

O PDF é gerado a partir desse snapshot e do modelo do evento. Revogar ou reemitir nunca altera o snapshot antigo: a reemissão cria um novo certificado e marca o anterior como substituído.

## O que a página pública de verificação mostra

Em `/validar/<código>` mostramos apenas:

- status (válido, revogado ou substituído, com link para o substituto),
- nome do titular (completo ou mascarado, conforme o evento),
- função, título da atividade (quando houver), carga horária, data de emissão,
- nome e período do evento, instituição emissora,
- campos do formulário **explicitamente liberados** pelo organizador (nenhum por padrão).

Nunca juntamos de volta aos dados de inscrição na verificação: tudo vem do snapshot. Campos sensíveis (CPF, telefone, e-mail, nascimento) nunca devem ser liberados e o editor avisa antes de expor.

## Por que guardamos assim

- **Auditabilidade:** qualquer pessoa pode verificar um código sem expor dados além do necessário.
- **Imutabilidade:** o certificado vale pelo que foi atestado na emissão, não pelo que mudou depois.
- **Minimização (LGPD):** a página pública só revela o que o organizador liberou; o resto fica restrito ao titular e à organização.

## Retenção e direitos

Certificados ficam disponíveis enquanto o evento existir. Para corrigir o nome ou questionar dados, fale com a organização do evento antes da emissão — ou peça reemissão após emitido. Para exercer direitos LGPD (acesso, correção, eliminação), use os canais do evento.
