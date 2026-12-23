# Tells Windows that the computer is in use until the given program ends. Nothing is changed permanently.
param([int]$ParentId)
Add-Type -Namespace PersistentOpus -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
while (Get-Process -Id $ParentId -ErrorAction SilentlyContinue) {
    [PersistentOpus.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null
    Start-Sleep -Seconds 30
}
