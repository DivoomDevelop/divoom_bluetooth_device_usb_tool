# Explicit manual regression only. Sends zeros to a single Divoom speaker.
# Leaves the default device, system volume and microphone untouched.
param([ValidateRange(3,600)][int]$Seconds=20)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Diagnostics;
public class DivoomPlayback {
 [StructLayout(LayoutKind.Sequential,Pack=2)] public struct Format{public ushort tag,ch; public uint rate,bps;public ushort align,bits,cb;}
 [StructLayout(LayoutKind.Sequential)] public struct Header{public IntPtr data;public uint size,recorded;public IntPtr user; public uint flags,loops;public IntPtr next,reserved;}
 [StructLayout(LayoutKind.Sequential)] public struct Time{public uint type,value,unused;}
 [DllImport("winmm.dll")] static extern uint waveOutGetNumDevs();
 [DllImport("winmm.dll")] static extern uint waveOutGetDevCapsW(UIntPtr id,IntPtr caps,uint n);
 [DllImport("winmm.dll")] static extern uint waveOutOpen(out IntPtr h,uint id,ref Format f,IntPtr cb,IntPtr instance,uint flags);
 [DllImport("winmm.dll")] static extern uint waveOutClose(IntPtr h);
 [DllImport("winmm.dll")] static extern uint waveOutReset(IntPtr h);
 [DllImport("winmm.dll")] static extern uint waveOutPrepareHeader(IntPtr h,IntPtr p,uint size);
 [DllImport("winmm.dll")] static extern uint waveOutUnprepareHeader(IntPtr h,IntPtr p,uint size);
 [DllImport("winmm.dll")] static extern uint waveOutWrite(IntPtr h,IntPtr p,uint size);
 [DllImport("winmm.dll")] static extern uint waveOutGetPosition(IntPtr h,ref Time t,uint n);
 static void ok(uint rc){if(rc!=0)throw new Exception("waveOut rc "+rc);}
 public static void Play(int seconds){
 uint index=uint.MaxValue;
 IntPtr mem=Marshal.AllocHGlobal(84);
 try{for(uint i=0;i<waveOutGetNumDevs();i++){
 if(waveOutGetDevCapsW((UIntPtr)i,mem,84)!=0)continue;
 string name=Marshal.PtrToStringUni(IntPtr.Add(mem,8));
 if(!name.Contains("Divoom Audio"))continue;
 if(index!=uint.MaxValue)throw new Exception("Multiple speakers");
 index=i;Console.WriteLine(name);
 }}finally{Marshal.FreeHGlobal(mem);}
 if(index==uint.MaxValue)throw new Exception("Speaker not found");
 Format f=new Format{tag=1,ch=2,rate=48000,bps=192000,align=4,bits=16};
 IntPtr h;
 ok(waveOutOpen(out h,index,ref f,IntPtr.Zero,IntPtr.Zero,0));
 IntPtr[] buffers=new IntPtr[5];
 int prepared=0,done=0,empty=0;
 uint sz=(uint)Marshal.SizeOf(typeof(Header));
 try{
 for(int i=0;i<5;i++){
 IntPtr p=buffers[i]=Marshal.AllocHGlobal((int)sz+38400);
 IntPtr data=IntPtr.Add(p,(int)sz);Marshal.Copy(new byte[38400],0,data,38400);
 Marshal.StructureToPtr(new Header{data=data,size=38400},p,false);
 ok(waveOutPrepareHeader(h,p,sz));prepared++;ok(waveOutWrite(h,p,sz));
 }
 Stopwatch watch=Stopwatch.StartNew();
 long last=0,max=0;uint pos=0;
 Console.WriteLine("UAC PLAY "+DateTime.Now.ToString("HH:mm:ss.fff"));
 while(watch.ElapsedMilliseconds<seconds*1000){
 Thread.Sleep(20);
 int count=0;
 foreach(IntPtr p in buffers){
 if((Marshal.ReadInt32(p,IntPtr.Size*2+8)&1)==0)continue;
 ok(waveOutWrite(h,p,sz));done++;count++;
 }
 if(count==5)empty++;
 Time t=new Time{type=2};ok(waveOutGetPosition(h,ref t,12));
 if(t.type!=2||t.value<pos)throw new Exception("position invalid");
 if(t.value>pos){max=Math.Max(max,watch.ElapsedMilliseconds-last);last=watch.ElapsedMilliseconds;pos=t.value;}
 }
 Console.WriteLine("UAC END "+DateTime.Now.ToString("HH:mm:ss.fff")+" samples="+pos+" elapsedMs="+watch.ElapsedMilliseconds+" completed="+done+" empty="+empty+" maxProgressGapMs="+max);
 if(empty!=0||pos<seconds*48000-24000||done<seconds*5-3)throw new Exception("audio stream stalled");
 }finally{
 ok(waveOutReset(h));
 for(int j=0;j<prepared;j++)ok(waveOutUnprepareHeader(h,buffers[j],sz));
 ok(waveOutClose(h));
 foreach(IntPtr p in buffers)if(p!=IntPtr.Zero)Marshal.FreeHGlobal(p);
 }
 }
}
'@
[DivoomPlayback]::Play($Seconds)
