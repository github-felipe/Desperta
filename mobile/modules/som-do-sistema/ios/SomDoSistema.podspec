require 'json'

# Podspec do alvo iOS do módulo LOCAL `som-do-sistema`.
#
# O pod tem de se chamar como o diretório `ios/` irmão está publicado — o
# autolinking do Expo resolve o podspec pelo basename do arquivo e nomeia o pod
# por ele (`expo-modules-autolinking/build/platforms/apple/apple.js`,
# `resolveModuleAsync` → `podName: basename(podspec)`). Um nome divergente
# registra um pod que o Podfile não encontra.
#
# `:ios => '16.4'` casa com os demais pods do SDK 58 (expo-modules-core,
# expo-audio, expo-secure-store). O AlarmKit é iOS 26+, mas o pod NÃO sobe o
# mínimo: o framework é fraco-linkado e o código é guardado por
# `#if canImport(AlarmKit)` + `#available(iOS 26.0, *)`. Subir o mínimo para 26
# faria o app deixar de instalar em iOS ≤ 25 — justamente a faixa que o card
# B1-E manda atender com o toque próprio de ≤ 30 s.

package = JSON.parse(File.read(File.join(__dir__, '..', '..', 'package.json'))) rescue {}

Pod::Spec.new do |s|
  s.name           = 'SomDoSistema'
  s.version        = package['version'] || '0.1.0'
  s.summary        = 'Som e despertador do sistema (Android: canal/URI de alarme; iOS: AlarmKit)'
  s.description    = 'Módulo local do Desperta. No iOS 26+ agenda o despertador pelo AlarmKit, que vence Foco e modo Silencioso; em iOS ≤ 25 não faz nada e o app usa notificação com toque próprio ≤ 30 s.'
  s.license        = { type: 'MIT' }
  s.author         = 'Desperta'
  s.homepage       = 'https://github.com/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/expo/expo.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
