# androidbrowserhelper enables and starts some of its own components by class
# name (LauncherActivity's setComponentEnabledSetting), so their names must
# survive shrinking. Found on an emulator: "Component class c8 does not exist".
-keep class com.google.androidbrowserhelper.** { *; }
