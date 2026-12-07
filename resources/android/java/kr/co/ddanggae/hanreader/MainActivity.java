package kr.co.ddanggae.hanreader;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

// `npx cap add android`가 만드는 MainActivity를 scripts/patch-manifest.mjs가 이 파일로 바꾼다.
// 앱 안에 둔 플러그인(HanPrintPlugin: PDF로 저장, HanBillingPlugin: 광고 지우기 결제)을 등록한다.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(HanPrintPlugin.class);
        registerPlugin(HanBillingPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
