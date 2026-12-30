# Apply the safe per-user install-path macro before electron-builder expands it.
!macro customInstallMode
  !include "safePerUserInstallMode.nsh"
!macroend
