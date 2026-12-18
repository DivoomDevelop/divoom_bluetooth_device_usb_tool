#pragma once
#ifdef _MSC_VER
#define __attribute__(x)
#endif
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include "cJSON.h"
typedef uint32_t uint32;
typedef unsigned char uint8;
typedef int OS_SEM;
typedef struct { int dest_id,msg_id,msg_type; uint8 *data; } divoom_sys_msg_info;
#define DIVOOM_SYS_CLOCK_LIST_SAVE_DIR "."
#define DIVOOM_SYS_CLOCK_LIST_SAVE_BACK_DIR "./rom"
#define DIVOOM_SD_WRITE_BASE_DIR "."
#define DIVOOM_WARNING_ROOM_SIZE 3096
#define DM_SEEK_SET SEEK_SET
#define DIVOOM_MODEL_ID 343
#define DIVOOM_MODEL_LIGHT_APP 1
#define DIVOOM_LIGHT_APP_EVENT_SET_CLOCK_INDEX 1
#define DIVOOM_LIGHT_APP_EVENT_USB_FACE_REFRESH 2
#define divoom_system_malloc malloc
#define divoom_system_malloc_out malloc
#define divoom_system_free free
#define divoom_print(...) ((void)0)
#define divoom_fread(f,b,n) ((int)fread(b,1,n,f))
#define divoom_fwrite(f,b,n) ((int)fwrite(b,1,n,f))
#define divoom_fopen(p,m) fopen(p,strcmp(m,"r")==0?"rb":"wb+")
#define divoom_fseek fseek
#define divoom_fclose fclose
#define divoom_app_com_del_file remove
#define divoom_main_get_version() 343013
#define os_sem_pend(...) ((void)0)
#define os_sem_post(...) ((void)0)
#define os_sem_create(...) ((void)0)
#define os_time_dly(...) ((void)0)
#define task_create(...) 0
#define divoom_system_font_check_font(f) ((f)==2||(f)==62)
static int current=1084,brightness=40,screen=1;
static int divoom_flen(FILE *f){fseek(f,0,SEEK_END);int n=ftell(f);rewind(f);return n;}
static int divoom_app_com_file_exist(char *p){FILE *f=fopen(p,"rb");if(!f)return 0;fclose(f);return 1;}
static char *divoom_app_com_read_file(char *p,int *len){
    FILE *f=fopen(p,"rb");if(!f)return NULL;
    int n=divoom_flen(f);char *b=calloc(n+1,1);fread(b,1,n,f);fclose(f);return b;
}
static void divoom_get_free_space(const char *s,uint32 *n){*n=divoom_app_com_file_exist("full.flag")?10:100000;}
static int selections,refreshes;
static void divoom_sys_model_crl_msg_push(divoom_sys_msg_info *m){
    int id=*(int *)m->data;
    if(m->msg_id==DIVOOM_LIGHT_APP_EVENT_SET_CLOCK_INDEX){current=id;selections++;}
    else if(m->msg_id==DIVOOM_LIGHT_APP_EVENT_USB_FACE_REFRESH && current==id)refreshes++;
    else abort();
    free(m->data);
}
static int divoom_light_app_get_cur_clock_id(void){return current;}
static void divoom_main_set_sys_light(int v){brightness=v;}
static int divoom_light_app_get_screen_status(int v){if(v!=255)screen=v;return screen;}
static int custom_hid_tx_data(int id,uint8 *buf,int n){
    for(int i=0;i<n&&buf[i];i++)putchar(buf[i]);fflush(stdout);return n;
}
