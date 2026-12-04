package kr.co.ddanggae.hanreader;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 보고 있는 문서를 안드로이드 인쇄 창으로 넘긴다. 인쇄 창에서 'PDF로 저장'을 고르면 PDF 파일이 된다.
 * 웹뷰가 인쇄용 CSS(style.css의 @media print)로 다시 그리므로 글자가 글자 그대로(찾기·복사 가능) PDF에 들어간다.
 * 앱 웹뷰에서는 window.print()가 동작하지 않아 이 플러그인을 쓴다. JS: Capacitor.Plugins.HanPrint.print({ name })
 */
@CapacitorPlugin(name = "HanPrint")
public class HanPrintPlugin extends Plugin {

    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "한리더 문서");
        getActivity().runOnUiThread(() -> {
            try {
                WebView webView = getBridge().getWebView();
                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(name);
                PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .build();
                pm.print(name, adapter, attrs);
                call.resolve();
            } catch (Exception e) {
                call.reject("인쇄 창을 열 수 없습니다: " + e.getMessage());
            }
        });
    }
}
