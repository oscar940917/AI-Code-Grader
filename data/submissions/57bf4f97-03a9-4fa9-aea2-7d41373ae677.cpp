#include <stdio.h>
#include <math.h>
int main(){
    int max=-'inf'+1,min='inf',now=0;
    char c;
    while(1){
        scanf("%c",&c);
        // printf("1");
        if(c==' '){
            if(max<now){
                max=now;
            }
            if(min>now){
                min=now;
            }
            now=0;
            continue;
        }
        if(c=='\n'){
            if(max<now){
                max=now;
            }
            if(min>now){
                min=now;
            }
            printf("最大值:%d,最小值:%d",max,min);
            break;
        }
        now*=10;
        now+=c-'0';
    }
}