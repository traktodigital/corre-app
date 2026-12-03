# CORRE — instruções para agentes

## Versões enviadas às lojas

Todo build enviado à Google Play (ou à App Store) sai de um commit e ganha uma
tag anotada nesse commit: `android/v<versionName>+<versionCode>` (iOS:
`ios/v<versão>+<build>`), com a faixa e a data do envio na mensagem. Passo a
passo e comandos na seção "Release Android" do `README.md`. Antes de gerar um
build novo, confira o último `versionCode` com
`git tag -l 'android/*' --sort=-v:refname | head -1`.
