# RavenDrive: readings taken from Windows' own programming interfaces instead of from the text its
# tools print. The tools' text is translated with Windows; these calls are not. Dot-sourced by the
# scripts that need one:  . (Join-Path $PSScriptRoot 'native.ps1')
# Each function compiles only its own small piece, the first time it is called.
#
# Some PCs do not let PowerShell compile (a locked-down work PC, an antivirus rule). The power and
# counter readers then fall back to a second way, so the app keeps working there. Setting
# RAVENDRIVE_NO_COMPILE=1 forces that second way, for tests.
function Test-CanCompile { return -not $env:RAVENDRIVE_NO_COMPILE }

# USB selective suspend on the active power plan, on mains power: 0 = off, 1 = on, $null = not readable.
# The same figure "powercfg /q" prints as "Current AC Power Setting Index".
function Get-UsbSuspendAc {
  try {
    if (-not (Test-CanCompile)) { throw 'no compile' }
    if (-not ('RavenDrive.Power' -as [type])) {
      Add-Type -ErrorAction Stop -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace RavenDrive {
  public static class Power {
    [DllImport("powrprof.dll")] static extern uint PowerGetActiveScheme(IntPtr root, out IntPtr scheme);
    [DllImport("powrprof.dll")] static extern uint PowerReadACValueIndex(IntPtr root, ref Guid scheme, ref Guid sub, ref Guid setting, out uint index);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
    public static int AcIndex(string sub, string setting) {
      IntPtr p;
      if (PowerGetActiveScheme(IntPtr.Zero, out p) != 0) return -1;
      try {
        Guid scheme = (Guid)Marshal.PtrToStructure(p, typeof(Guid));
        Guid a = new Guid(sub), b = new Guid(setting);
        uint v;
        return PowerReadACValueIndex(IntPtr.Zero, ref scheme, ref a, ref b, out v) == 0 ? (int)v : -1;
      } finally { LocalFree(p); }
    }
  }
}
'@
    }
    $v = [RavenDrive.Power]::AcIndex('2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226')
    if ($v -ge 0) { return $v }
  } catch { }
  # Second way: powercfg's text, read by position and not by its words. It ends with two lines that
  # each close with a hex figure: mains power first, then battery.
  try {
    $hex = @(powercfg /q SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 2>$null |
             Where-Object { $_ -match ':\s*0x([0-9a-fA-F]{8})\s*$' } | ForEach-Object { $_ -replace '.*0x([0-9a-fA-F]{8})\s*$', '$1' })
    if ($hex.Count -ge 2) { return [Convert]::ToInt32($hex[$hex.Count - 2], 16) }
  } catch { }
  return $null
}

# Performance counters by their English names, whatever language Windows shows.
# (Get-Counter wants the names in the display language, so an English path fails on a German Windows.)
#   $c = New-Counters @('\Processor Information(_Total)\% DPC Time', ...)
#   $c.Read()   one value per counter, in the same order; call it about once a second
#   $c.Paced    true when Read() itself takes the second (the second way below), so the caller does not wait as well
function New-Counters([string[]]$Paths) {
  if (-not (Test-CanCompile)) { return New-CountersByName $Paths }
  try { return New-CountersByApi $Paths } catch { return New-CountersByName $Paths }
}

# Second way: Get-Counter. It only knows the counters by their names in the display language, so this
# works on an English Windows and reports an error on a translated one.
function New-CountersByName([string[]]$Paths) {
  [void](Get-Counter -Counter $Paths -ErrorAction Stop)             # fails here, loudly, if the names are not known
  $o = New-Object psobject -Property @{ Paths = $Paths; Paced = $true }
  $o | Add-Member -MemberType ScriptMethod -Name Read -Value {
    $samples = (Get-Counter -Counter $this.Paths -ErrorAction Stop).CounterSamples
    $out = New-Object double[] $this.Paths.Count
    for ($i = 0; $i -lt $this.Paths.Count; $i++) {
      $tail = ($this.Paths[$i] -split '\\')[-1]
      $s = $samples | Where-Object { $_.Path -like ('*\' + $tail) } | Select-Object -First 1
      $out[$i] = if ($s) { $s.CookedValue } else { [double]::NaN }
    }
    return , $out
  }
  $o | Add-Member -MemberType ScriptMethod -Name Close -Value { }
  return $o
}

function New-CountersByApi([string[]]$Paths) {
  if (-not ('RavenDrive.Counters' -as [type])) {
    Add-Type -ErrorAction Stop -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace RavenDrive {
  public sealed class Counters {
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhOpenQueryW(string source, IntPtr user, out IntPtr query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhAddEnglishCounterW(IntPtr query, string path, IntPtr user, out IntPtr counter);
    [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr query);
    [DllImport("pdh.dll")] static extern uint PdhGetFormattedCounterValue(IntPtr counter, uint format, IntPtr type, out Value value);
    [DllImport("pdh.dll")] static extern uint PdhCloseQuery(IntPtr query);
    [StructLayout(LayoutKind.Explicit)] struct Value { [FieldOffset(0)] public uint Status; [FieldOffset(8)] public double Number; }
    IntPtr query;
    readonly IntPtr[] counters;
    public bool Paced { get { return false; } }
    public Counters(string[] paths) {
      uint r = PdhOpenQueryW(null, IntPtr.Zero, out query);
      if (r != 0) throw new Exception("Windows would not open its counters (0x" + r.ToString("X8") + ").");
      counters = new IntPtr[paths.Length];
      for (int i = 0; i < paths.Length; i++) {
        r = PdhAddEnglishCounterW(query, paths[i], IntPtr.Zero, out counters[i]);
        if (r != 0) { PdhCloseQuery(query); throw new Exception("Counter not found: " + paths[i] + " (0x" + r.ToString("X8") + ")."); }
      }
      PdhCollectQueryData(query);                      // the first sample; rates need two
    }
    public double[] Read() {
      uint r = PdhCollectQueryData(query);
      if (r != 0) throw new Exception("Windows stopped giving the counters (0x" + r.ToString("X8") + ").");
      double[] o = new double[counters.Length];
      for (int i = 0; i < counters.Length; i++) {
        Value v;
        o[i] = PdhGetFormattedCounterValue(counters[i], 0x00000200 | 0x00008000, IntPtr.Zero, out v) == 0 ? v.Number : double.NaN;   // double, not capped at 100
      }
      return o;
    }
    public void Close() { if (query != IntPtr.Zero) { PdhCloseQuery(query); query = IntPtr.Zero; } }
  }
}
'@
  }
  return New-Object RavenDrive.Counters (, $Paths)
}

# Every Wi-Fi interface Windows has switched on, from the wireless service itself:
#   guid, name, state ('connected' or 'idle'), ssid, channel, band ('2.4 GHz', '5 GHz', '6 GHz'), radioTypes
# An adapter that is switched off is not listed. The same facts "netsh wlan show interfaces / drivers" prints.
function Get-WifiInterfaces {
  try {
    if (-not ('RavenDrive.Wlan' -as [type])) {
      Add-Type -ErrorAction Stop -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
namespace RavenDrive {
  public sealed class WifiInfo {
    public string Guid, Name, State, Ssid, Band, RadioTypes;
    public int Channel;          // 0 = not known
    public int FrequencyMHz;     // 0 = not known
  }
  public static class Wlan {
    [DllImport("wlanapi.dll")] static extern uint WlanOpenHandle(uint version, IntPtr reserved, out uint negotiated, out IntPtr handle);
    [DllImport("wlanapi.dll")] static extern uint WlanCloseHandle(IntPtr handle, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern uint WlanEnumInterfaces(IntPtr handle, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] static extern uint WlanQueryInterface(IntPtr handle, ref Guid iface, int opcode, IntPtr reserved, out uint size, out IntPtr data, IntPtr type);
    [DllImport("wlanapi.dll")] static extern uint WlanGetInterfaceCapability(IntPtr handle, ref Guid iface, IntPtr reserved, out IntPtr capability);
    [DllImport("wlanapi.dll")] static extern uint WlanGetNetworkBssList(IntPtr handle, ref Guid iface, IntPtr ssid, int bssType, bool security, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr p);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct InterfaceInfo { public Guid Id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Description; public int State; }
    [StructLayout(LayoutKind.Sequential)]
    struct Ssid { public uint Length; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 32)] public byte[] Bytes; }
    [StructLayout(LayoutKind.Sequential)]
    struct Association {
      public Ssid Ssid; public int BssType; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 6)] public byte[] Bssid;
      public int PhyType; public uint PhyIndex; public uint Quality; public uint RxRate; public uint TxRate;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Connection { public int State; public int Mode; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Profile; public Association Association; }
    [StructLayout(LayoutKind.Sequential)]
    struct RateSet { public uint Length; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 126)] public ushort[] Rates; }
    [StructLayout(LayoutKind.Sequential)]
    struct BssEntry {
      public Ssid Ssid; public uint PhyId; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 6)] public byte[] Bssid;
      public int BssType; public int PhyType; public int Rssi; public uint LinkQuality;
      [MarshalAs(UnmanagedType.U1)] public bool InRegDomain; public ushort BeaconPeriod;
      public ulong Timestamp; public ulong HostTimestamp; public ushort Capability;
      public uint CenterFrequencyKHz; public RateSet Rates; public uint IeOffset; public uint IeSize;
    }

    static string PhyName(int phy) {
      switch (phy) { case 4: return "802.11a"; case 5: return "802.11b"; case 6: return "802.11g"; case 7: return "802.11n";
                     case 8: return "802.11ac"; case 10: return "802.11ax"; case 11: return "802.11be"; default: return null; }
    }
    static string BandOf(int mhz, int channel) {
      if (mhz >= 2400 && mhz < 2500) return "2.4 GHz";
      if (mhz >= 4900 && mhz < 5925) return "5 GHz";
      if (mhz >= 5925 && mhz < 7200) return "6 GHz";
      if (mhz == 0 && channel >= 1 && channel <= 14) return "2.4 GHz";      // no frequency: a channel this low is 2.4 GHz on every adapter that lacks 6 GHz
      if (mhz == 0 && channel >= 32 && channel <= 177) return "5 GHz";
      return null;
    }
    static bool Same(byte[] a, byte[] b) { for (int i = 0; i < 6; i++) if (a[i] != b[i]) return false; return true; }

    public static WifiInfo[] Interfaces() {
      List<WifiInfo> found = new List<WifiInfo>();
      uint negotiated; IntPtr handle;
      if (WlanOpenHandle(2, IntPtr.Zero, out negotiated, out handle) != 0) return found.ToArray();   // the wireless service is not running
      try {
        IntPtr list;
        if (WlanEnumInterfaces(handle, IntPtr.Zero, out list) != 0) return found.ToArray();
        try {
          int count = Marshal.ReadInt32(list);
          int step = Marshal.SizeOf(typeof(InterfaceInfo));
          for (int i = 0; i < count; i++) {
            InterfaceInfo it = (InterfaceInfo)Marshal.PtrToStructure(new IntPtr(list.ToInt64() + 8 + (long)i * step), typeof(InterfaceInfo));
            Guid id = it.Id;
            WifiInfo w = new WifiInfo();
            w.Guid = id.ToString("B").ToUpperInvariant(); w.Name = it.Description;
            w.State = it.State == 1 ? "connected" : "idle";                    // wlan_interface_state_connected = 1

            IntPtr cap;
            if (WlanGetInterfaceCapability(handle, ref id, IntPtr.Zero, out cap) == 0) {
              try {
                int n = Math.Min(Marshal.ReadInt32(cap, 16), 64);              // dwNumberOfSupportedPhys, then the list
                List<string> names = new List<string>();
                for (int k = 0; k < n; k++) { string s = PhyName(Marshal.ReadInt32(cap, 20 + 4 * k)); if (s != null && !names.Contains(s)) names.Add(s); }
                if (names.Count > 0) w.RadioTypes = string.Join(" ", names.ToArray());
              } finally { WlanFreeMemory(cap); }
            }

            if (it.State == 1) {
              uint size; IntPtr data;
              byte[] bssid = null;
              if (WlanQueryInterface(handle, ref id, 7, IntPtr.Zero, out size, out data, IntPtr.Zero) == 0) {     // current connection
                try {
                  Connection c = (Connection)Marshal.PtrToStructure(data, typeof(Connection));
                  int len = (int)Math.Min(c.Association.Ssid.Length, 32);
                  w.Ssid = Encoding.UTF8.GetString(c.Association.Ssid.Bytes, 0, len);
                  bssid = c.Association.Bssid;
                } finally { WlanFreeMemory(data); }
              }
              if (WlanQueryInterface(handle, ref id, 8, IntPtr.Zero, out size, out data, IntPtr.Zero) == 0) {     // channel number
                try { w.Channel = Marshal.ReadInt32(data); } finally { WlanFreeMemory(data); }
              }
              IntPtr bss;
              if (bssid != null && WlanGetNetworkBssList(handle, ref id, IntPtr.Zero, 3, false, IntPtr.Zero, out bss) == 0) {
                try {
                  int entries = Marshal.ReadInt32(bss, 4);
                  int each = Marshal.SizeOf(typeof(BssEntry));
                  for (int k = 0; k < entries; k++) {
                    BssEntry e = (BssEntry)Marshal.PtrToStructure(new IntPtr(bss.ToInt64() + 8 + (long)k * each), typeof(BssEntry));
                    if (Same(e.Bssid, bssid)) { w.FrequencyMHz = (int)(e.CenterFrequencyKHz / 1000); break; }
                  }
                } finally { WlanFreeMemory(bss); }
              }
              w.Band = BandOf(w.FrequencyMHz, w.Channel);
            }
            found.Add(w);
          }
        } finally { WlanFreeMemory(list); }
      } finally { WlanCloseHandle(handle, IntPtr.Zero); }
      return found.ToArray();
    }
  }
}
'@
    }
    return @([RavenDrive.Wlan]::Interfaces())
  } catch { return @() }
}
