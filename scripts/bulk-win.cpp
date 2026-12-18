// Build with scripts/build-bulk.ps1. Only BR28 LUN 0 with the exact HID
// USB ancestor is eligible. The application never opens a filesystem volume,
// writes sectors or accepts arbitrary SCSI commands.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <initguid.h>
#include <winioctl.h>
#include <ntddscsi.h>
#include <setupapi.h>
#include <cfgmgr32.h>
#include <wincodec.h>
#include <wrl/client.h>
#include <wincrypt.h>
#include <cstdio>
#include <cstdlib>
#include <io.h>
#include <fcntl.h>
#include <string>
#include <vector>
using Microsoft::WRL::ComPtr;
static std::vector<BYTE> pixels,bgr;
static BYTE jpg[65536];
static DWORD width,height;
static IWICImagingFactory *factory;
static HANDLE open_target(const wchar_t *serial) {
    if(wcslen(serial)!=16||wcsspn(serial,L"0123456789abcdefABCDEF")!=16)return INVALID_HANDLE_VALUE;
    std::wstring target=std::wstring(L"USB\\VID_4C4A&PID_5455\\")+serial;
    HDEVINFO set=SetupDiGetClassDevsW(&GUID_DEVINTERFACE_DISK,nullptr,nullptr,DIGCF_DEVICEINTERFACE|DIGCF_PRESENT);
    if(set==INVALID_HANDLE_VALUE)return INVALID_HANDLE_VALUE;
    HANDLE h=INVALID_HANDLE_VALUE;
    DWORD error=ERROR_NOT_FOUND;
    SP_DEVICE_INTERFACE_DATA ifc={sizeof(ifc)};
    for(DWORD i=0;SetupDiEnumDeviceInterfaces(set,nullptr,&GUID_DEVINTERFACE_DISK,i,&ifc);i++){
        DWORD n=0;
        SetupDiGetDeviceInterfaceDetailW(set,&ifc,nullptr,0,&n,nullptr);
        if(!n)continue;
        std::vector<BYTE> buf(n);
        auto detail=reinterpret_cast<PSP_DEVICE_INTERFACE_DETAIL_DATA_W>(buf.data());
        detail->cbSize=sizeof(*detail);
        SP_DEVINFO_DATA dev={sizeof(dev)};
        if(!SetupDiGetDeviceInterfaceDetailW(set,&ifc,detail,n,nullptr,&dev))continue;
        wchar_t id[MAX_DEVICE_ID_LEN]={};
        DEVINST dn=dev.DevInst;
        if(CM_Get_Device_IDW(dn,id,MAX_DEVICE_ID_LEN,0)!=CR_SUCCESS)continue;
        std::wstring name(id);
        if(name.find(L"USBSTOR\\DISK&VEN_BR28&PROD_UDISK&")!=0||name.size()<2||name.substr(name.size()-2)!=L"&0")continue;
        DEVINST parent,root;
        if(CM_Get_Parent(&parent,dn,0)!=CR_SUCCESS||CM_Get_Device_IDW(parent,id,MAX_DEVICE_ID_LEN,0)!=CR_SUCCESS||
           std::wstring(id).find(L"USB\\VID_4C4A&PID_5455&MI_00\\")!=0||
           CM_Get_Parent(&root,parent,0)!=CR_SUCCESS||CM_Get_Device_IDW(root,id,MAX_DEVICE_ID_LEN,0)!=CR_SUCCESS||
           _wcsicmp(id,target.c_str())!=0)continue;
        h=CreateFileW(detail->DevicePath,GENERIC_READ|GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,
                      nullptr,OPEN_EXISTING,0,nullptr);
        if(h==INVALID_HANDLE_VALUE)error=GetLastError();
        break;
    }
    SetupDiDestroyDeviceInfoList(set);SetLastError(error);return h;
}
static DWORD transmit(HANDLE h,BYTE *data,DWORD size,DWORD token) {
    struct Io {SCSI_PASS_THROUGH_DIRECT s; ULONG padding; BYTE sense[32];} io={};
    auto &s=io.s;
    s.Length=sizeof(s);s.CdbLength=16;s.SenseInfoLength=sizeof(io.sense);
    s.DataIn=SCSI_IOCTL_DATA_OUT;s.DataTransferLength=size;
    s.TimeOutValue=3;s.DataBuffer=data;s.SenseInfoOffset=offsetof(Io,sense);
    s.Cdb[0]=0xc9;
    for(int i=0;i<4;i++)s.Cdb[i+2]=(BYTE)(token>>(24-8*i));
    memcpy(s.Cdb+10,"DVJPG1",6);
    DWORD got=0;
    if(!DeviceIoControl(h,IOCTL_SCSI_PASS_THROUGH_DIRECT,&io,sizeof(io),&io,sizeof(io),&got,nullptr))return GetLastError();
    return s.ScsiStatus||s.DataTransferLength!=size?ERROR_WRITE_FAULT:0;
}
static int compressJpeg(float quality){
    ComPtr<IWICStream> stream;ComPtr<IWICBitmapEncoder> enc;
    ComPtr<IWICBitmapFrameEncode> frame;ComPtr<IPropertyBag2> bag;
    if(FAILED(factory->CreateStream(&stream))||FAILED(stream->InitializeFromMemory(jpg,sizeof(jpg)))||
       FAILED(factory->CreateEncoder(GUID_ContainerFormatJpeg,nullptr,&enc))||
       FAILED(enc->Initialize(stream.Get(),WICBitmapEncoderNoCache))||FAILED(enc->CreateNewFrame(&frame,&bag)))return 0;
    PROPBAG2 opt={};opt.pstrName=const_cast<wchar_t *>(L"ImageQuality");
    VARIANT q={};q.vt=VT_R4;q.fltVal=quality;
    WICPixelFormatGUID fmt=GUID_WICPixelFormat24bppBGR;
    if(FAILED(bag->Write(1,&opt,&q))||FAILED(frame->Initialize(bag.Get()))||FAILED(frame->SetSize(width,height))||
       FAILED(frame->SetPixelFormat(&fmt))||fmt!=GUID_WICPixelFormat24bppBGR||
       FAILED(frame->WritePixels(height,width*3,static_cast<UINT>(bgr.size()),bgr.data()))||FAILED(frame->Commit())||FAILED(enc->Commit()))return 0;
    ULARGE_INTEGER pos={};LARGE_INTEGER move={};
    if(FAILED(stream->Seek(move,STREAM_SEEK_CUR,&pos)))return 0;
    return (int)pos.QuadPart;
}
static DWORD crc(const BYTE *p,int len){
    DWORD v=~0u;
    while(len--){v^=*p++;for(int j=0;j<8;j++)v=(v>>1)^((0u-(v&1))&0xedb88320u);}
    return ~v;
}
int wmain(int argc,wchar_t **argv){
    if(argc!=6)return 2;
    width=wcstoul(argv[4],nullptr,10);height=wcstoul(argv[5],nullptr,10);
    if(!width||width>4096||!height||height>4096)return 2;
    pixels.resize((std::max)(47100u,static_cast<unsigned>(4*width*height)));
    bgr.resize(3*width*height);
    DWORD id=wcstoul(argv[2],nullptr,10),token=wcstoul(argv[3],nullptr,10);
    if(!id||!token||token>0x7fffffff)return 2;
    _setmode(_fileno(stdin),_O_BINARY);
    setvbuf(stdout,nullptr,_IONBF,0);
    HANDLE h=open_target(argv[1]);
    if(h==INVALID_HANDLE_VALUE){printf("ERR open %lu\n",GetLastError());return 3;}
    BYTE *buf=(BYTE*)VirtualAlloc(nullptr,65536,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE);
    if(!buf||FAILED(CoInitializeEx(nullptr,COINIT_MULTITHREADED))||
       FAILED(CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&factory))))return 4;
    puts("READY");
    DWORD header[4],seq=0;
    while(fread(header,sizeof(header),1,stdin)==1){
        DWORD fmt=header[0],n=header[1],maxPacket=header[2],maxJpeg=header[3];
        if(maxPacket<512||maxPacket>63488||maxJpeg>47100||!maxJpeg)return 5;
        if(!n||fmt<1||fmt>4||(fmt==1?n!=width*height*4:n>47100)||fread(pixels.data(),1,n,stdin)!=n)return 5;
        BYTE *data=pixels.data();
        if(fmt==1){
            for(DWORD i=0;i<width*height;i++){
                bgr[i*3]=pixels[i*4+2];bgr[i*3+1]=pixels[i*4+1];bgr[i*3+2]=pixels[i*4];
            }
            n=compressJpeg(.78f);
            // Bound wire time on the full-speed composite bus, leaving room for UAC.
            if(!n||n>4900||n>maxJpeg)n=compressJpeg(.48f);
            if(!n||n>5800||n>maxJpeg)n=compressJpeg(.32f);
            if(!n||n>maxJpeg)n=compressJpeg(.18f);
            if(!n||n>maxJpeg){puts("ERR JPEG");return 6;}
            data=jpg;
        }
        int start=sprintf_s((char*)buf,256,"{\"DeviceId\":%lu,\"Token\":%lu,\"Seq\":%lu,\"Fmt\":%lu,\"Crc\":%lu,\"Data\":\"",id,token,++seq,fmt,crc(data,n));
        DWORD chars=63488-start-3;
        if(!CryptBinaryToStringA(data,n,CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF,(char*)buf+start,&chars))return 7;
        int end=start+chars;buf[end++]='"';buf[end++]='}';
        DWORD size=(end+512)&~511;
        if(size>maxPacket){puts("ERR frame too large for device");return 6;}
        memset(buf+end,' ',size-end);
        buf[size-1]='\n';
        DWORD err=transmit(h,buf,size,token);
        if(err){printf("ERR Bulk %lu\n",err);return 8;}
        printf("OK %lu %lu %lu\n",seq,n,size);
    }
    factory->Release();CoUninitialize();CloseHandle(h);
    return 0;
}
