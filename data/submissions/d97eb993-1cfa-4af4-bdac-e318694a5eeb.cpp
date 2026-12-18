#include <stdio.h>
long long GCD(long long a,long long b){while(b){long long r=a%b;a=b;b=r;}return a;}
long long LCM(long long a,long long b){return (a/GCD(a,b))*b;}
int main(void){int t;long long a,b;if(scanf("%d",&t)!=1)return 0;while(t-- && scanf("%lld %lld",&a,&b)==2)printf("%lld %lld\n",GCD(a,b),LCM(a,b));return 0;}