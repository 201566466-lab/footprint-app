#!/usr/bin/env ruby
# 在 CI 上把 Widget Extension target + Capacitor 插件 + App Group 注入到 Capacitor 生成的 Xcode 工程
# 依赖 macOS 自带的 xcodeproj gem（GitHub Actions macos runner 已预装）
require 'xcodeproj'
require 'fileutils'

PROJECT = 'ios/App/App.xcodeproj'
APP_DIR = 'ios/App'
WIDGET_SRC = 'widget-src'
GROUP_ID = 'group.com.tt.footprint'
APP_BUNDLE = 'com.tt.footprint'
WIDGET_BUNDLE = 'com.tt.footprint.widget'

puts '>>> 注入桌面小组件到 Xcode 工程...'

project = Xcodeproj::Project.open(PROJECT)
app_target = project.targets.find { |t| t.name == 'App' }
raise '未找到 App target' unless app_target

# ============ 1. 复制 Swift 源文件到工程目录（与 AppDelegate.swift 同级）============
FileUtils.mkdir_p("#{APP_DIR}/App/Widget")
FileUtils.cp("#{WIDGET_SRC}/FootprintWidget.swift", "#{APP_DIR}/App/FootprintWidget.swift")
FileUtils.cp("#{WIDGET_SRC}/WidgetDataPlugin.swift", "#{APP_DIR}/App/WidgetDataPlugin.swift")

# ============ 2. 写 entitlements ============
app_ent = "#{APP_DIR}/App/App.entitlements"
File.write(app_ent, <<~XML)
  <?xml version="1.0" encoding="UTF-8"?>
  <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
  <plist version="1.0">
  <dict>
    <key>com.apple.security.application-groups</key>
    <array>
      <string>#{GROUP_ID}</string>
    </array>
  </dict>
  </plist>
XML

widget_ent = "#{APP_DIR}/App/Widget/Widget.entitlements"
File.write(widget_ent, <<~XML)
  <?xml version="1.0" encoding="UTF-8"?>
  <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
  <plist version="1.0">
  <dict>
    <key>com.apple.security.application-groups</key>
    <array>
      <string>#{GROUP_ID}</string>
    </array>
  </dict>
  </plist>
XML

# ============ 3. 主 App target 加插件源文件 + App Group entitlement ============
# Capacitor 工程的源码 group path = 'App'，AppDelegate.swift 就在其中
src_group = project.main_group.find_subpath('App', true)
plugin_ref = src_group.new_reference('WidgetDataPlugin.swift')
plugin_ref.last_known_file_type = 'sourcecode.swift' if plugin_ref.respond_to?(:last_known_file_type=)
app_target.add_file_references([plugin_ref])

project.root_object.attributes['TargetAttributes'] ||= {}
ta = project.root_object.attributes['TargetAttributes']
ta[app_target.uuid] ||= {}
ta[app_target.uuid]['SystemCapabilities'] ||= {}
ta[app_target.uuid]['SystemCapabilities']['com.apple.ApplicationGroups.iOS'] = {
  'Enabled' => 1
}

app_target.build_configurations.each do |cfg|
  cfg.build_settings['CODE_SIGN_ENTITLEMENTS'] = 'App/App.entitlements'
  cfg.build_settings['CODE_SIGNING_ALLOWED'] = 'NO'
end

# ============ 4. 创建 Widget Extension target ============
widget_target = project.new_target(:app_extension, 'FootprintWidget', :ios, '14.0')

# 复用 App 源码 group（path='App'），文件已复制到该目录
widget_ref = src_group.find_file_by_path('FootprintWidget.swift') || src_group.new_reference('FootprintWidget.swift')
widget_ref.last_known_file_type = 'sourcecode.swift' if widget_ref.respond_to?(:last_known_file_type=)

# 添加源文件到 Widget target 的 Compile Sources
widget_target.add_file_references([widget_ref])

# Widget target build settings
widget_target.build_configurations.each do |cfg|
  cfg.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] = WIDGET_BUNDLE
  cfg.build_settings['PRODUCT_NAME'] = '$(TARGET_NAME)'
  cfg.build_settings['INFOPLIST_FILE'] = 'App/Widget/Widget-Info.plist'
  cfg.build_settings['CODE_SIGN_ENTITLEMENTS'] = 'App/Widget/Widget.entitlements'
  cfg.build_settings['SWIFT_VERSION'] = '5.0'
  cfg.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '14.0'
  cfg.build_settings['TARGETED_DEVICE_FAMILY'] = '1,2'
  cfg.build_settings['CODE_SIGNING_ALLOWED'] = 'NO'
  cfg.build_settings['SKIP_INSTALL'] = 'NO'
end

# Widget target 的 TargetAttributes（App Group）
ta[widget_target.uuid] ||= {}
ta[widget_target.uuid]['SystemCapabilities'] ||= {}
ta[widget_target.uuid]['SystemCapabilities']['com.apple.ApplicationGroups.iOS'] = { 'Enabled' => 1 }
ta[widget_target.uuid]['CreatedOnToolsVersion'] = '15.0'

# ============ 5. 主 App 嵌入 Widget（Embed App Extensions）============
# 用底层 API 创建 CopyFiles phase（dstSubfolderSpec=13 表示 PlugIns 目录）
embed_phase = project.new(Xcodeproj::Project::Object::PBXCopyFilesBuildPhase)
embed_phase.name = 'Embed App Extensions'
embed_phase.dst_subfolder_spec = '13'
embed_phase.build_action_mask = '0101'
app_target.build_phases << embed_phase
widget_product_ref = widget_target.product_reference
if widget_product_ref
  build_file = embed_phase.add_file_reference(widget_product_ref)
  build_file.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
end

# App target 依赖 Widget target
app_target.add_dependency(widget_target)

# ============ 6. 写 Widget Info.plist ============
widget_plist = "#{APP_DIR}/App/Widget/Widget-Info.plist"
File.write(widget_plist, <<~XML)
  <?xml version="1.0" encoding="UTF-8"?>
  <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
  <plist version="1.0">
  <dict>
    <key>CFBundleDevelopmentRegion</key><string>$(DEVELOPMENT_LANGUAGE)</string>
    <key>CFBundleDisplayName</key><string>足迹记录</string>
    <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
    <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
    <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
    <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
    <key>CFBundlePackageType</key><string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
    <key>CFBundleShortVersionString</key><string>1.0</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>MinimumOSVersion</key><string>14.0</string>
    <key>NSExtension</key>
    <dict>
      <key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string>
    </dict>
  </dict>
  </plist>
XML

project.save
puts '>>> Widget target 注入完成'
