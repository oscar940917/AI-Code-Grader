#include <iostream>
#include <string>
#include <algorithm>
#include <cctype>

using namespace std;

int main() {
    string s;
    if (cin >> s) {
        sort(s.begin(), s.end());
        for (char &c : s) {
            c = static_cast<char>(toupper(static_cast<unsigned char>(c)));
        }
        cout << s << '\n';
    }
    return 0;
}