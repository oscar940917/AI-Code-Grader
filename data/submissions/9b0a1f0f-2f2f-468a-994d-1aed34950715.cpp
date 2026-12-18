#include <iostream>
using namespace std;
int main()
{
    char n;
    int number=0;
    int total=0;
    while(cin >> n && n != '@')
    {

        if(n>='0'&&n<='9')
        {
            number++;
            total=total+n-'0';
        }
    }
    cout<<number<<" 個阿拉伯數字,和為 "<<total;
}