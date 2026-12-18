/* Compile the actual device parser and transaction code against a disposable
 * filesystem. This test does not use any USB device or user clock data. */
#include "divoom_usb_face.c"
static uint8 last_video[40960];
static int last_scale;
int dm_video_previous(uint8 *dst,int scale){
    if(scale!=last_scale)return 0;
    memcpy(dst,last_video,40960/(scale*scale));
    return 1;
}
int dm_video_present(uint8 *src,int scale,int ms){
    if(src && (scale!=1&&scale!=2&&scale!=4)) abort();
    if(src) memcpy(last_video,src,40960/(scale*scale));
    last_scale=src?scale:0;
    return 1;
}
int dm_face_boot(int id){static int boot=1084;if(id)boot=id;return boot;}
void divoom_config_get_device_info(uint32 *d,uint32 *p){*d=100001;}
uint8 divoom_config_get_sys_light(void){return brightness;}
void divoom_light_app_ctrl_screen_status(int on){screen=on;}
int dm_face_fonts(int *cursor,int *ids,int size,int session){
    /* An incomplete page can still have a continuation after absent files. */
    if(!*cursor){ids[0]=2;*cursor=32;return 1;}
    if(*cursor!=32)abort();
    ids[0]=62;*cursor=0;return 1;
}
/* Local test pipe only. Inspect the committed menu IDs and their native files. */
static void snapshot(void){
    int ids[100]={1084},n=dm_face_history(ids,1,100);
    Json *out=divoom_cJSON_CreateObject(),*menu=divoom_cJSON_CreateArray();
    NUM(out,"Current",current);NUM(out,"Boot",dm_face_boot(0));
    NUM(out,"Select",selections);NUM(out,"Refresh",refreshes);
    divoom_cJSON_AddItemToObject(out,"Menu",menu);
    for(int i=1;i<n;i++){
        char file[64];
        if(!dm_face_path(ids[i],2,file))abort();
        char *body=divoom_app_com_read_file(file,NULL);
        if(!body)abort();
        Json *cfg=divoom_cJSON_Parse(body);
        free(body);
        if(!cfg||INT(cfg,"ClockId")!=ids[i]||!dm_face_path(ids[i],1,file))abort();
        STR(cfg,"Background",file);
        divoom_cJSON_AddItemToArray(menu,cfg);
    }
    char *s=divoom_cJSON_PrintUnformatted(out);
    puts(s);fflush(stdout);free(s);divoom_cJSON_Delete(out);
}
int main(void){
    char s[LINE+2];dm_face_start();
    while(fgets(s,sizeof(s),stdin)){
        if(s[0]=='!'){snapshot();continue;}
        int len=strlen(s);
        for(int i=0;i<len;i+=64)dm_face_rx(NULL,(uint8*)s+i,len-i>64?64:len-i);
        if(complete)serve(epoch);
    }
    return 0;
}
