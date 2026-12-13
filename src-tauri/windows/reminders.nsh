; Protocol buttons use the registered TA-DA URI. A shortcut activator identity
; lets Windows retain classic Win32 notifications in Notification Center.
!define TADA_TOAST_ACTIVATOR "{19C279D4-A592-4939-9237-BE8120A4CE5B}"
!define TADA_PKEY_TOAST_ACTIVATOR "{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3},26"
!define TADA_VT_CLSID 72

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}" "DisplayName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}" "IconUri" "$INSTDIR\${MAINBINARYNAME}.exe"
  WriteRegStr SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}" "CustomActivator" "${TADA_TOAST_ACTIVATOR}"

  StrCpy $R9 "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  IfFileExists "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" 0 +2
    StrCpy $R9 "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("$R9", ${STGM_READWRITE})'
      ${IUnknown::QueryInterface} $0 '("${IID_IPropertyStore}",.r2)'
      ${If} $2 P<> 0
        System::Call '*(g "${TADA_TOAST_ACTIVATOR}") p.r3'
        System::Call '*${SYSSTRUCT_PROPERTYKEY}(${TADA_PKEY_TOAST_ACTIVATOR})p.r4'
        System::Call '*${SYSSTRUCT_PROPVARIANT}(${TADA_VT_CLSID},,&i${NSIS_PTR_SIZE} $3)p.r5'
        ${IPropertyStore::SetValue} $2 '($4,$5)'
        System::Free $3
        System::Free $4
        System::Free $5
        ${IPropertyStore::Commit} $2 ""
        ${IUnknown::Release} $2 ""
        ${IPersistFile::Save} $1 '("$R9",1)'
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegKey SHCTX "Software\Classes\AppUserModelId\${BUNDLEID}"
  ${EndIf}
!macroend
