package kr.co.ddanggae.hanreader;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Collections;
import java.util.List;

/**
 * 광고 지우기(1달러, 한 번 사면 평생) — 구글 플레이 결제.
 * 상품: Play Console의 '앱 내 상품'에 관리형(일회성) 상품 ID "remove_ads"로 만든다.
 * 결제 정보(카드 등)는 구글이 처리하고, 앱은 "샀는지"만 안다(개인정보처리방침 6항).
 *
 * JS: Capacitor.Plugins.HanBilling
 *   product()  → { price: "₩1,400" }        상품을 못 찾으면 reject(콘솔에 상품이 아직 없을 때 등)
 *   buy()      → { owned: true|false, pending: true|false, canceled: true|false }
 *   restore()  → { owned: true|false }      이미 샀는지(앱을 다시 깔았거나 다른 휴대폰일 때)
 */
@CapacitorPlugin(name = "HanBilling")
public class HanBillingPlugin extends Plugin {
    static final String PRODUCT_ID = "remove_ads";

    private BillingClient billing;
    private ProductDetails details;
    private PluginCall buyCall; // 결제 창 결과를 기다리는 buy() 호출

    @Override
    public void load() {
        billing = BillingClient.newBuilder(getContext())
                .setListener(this::onPurchasesUpdated)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .build();
    }

    @Override
    protected void handleOnDestroy() {
        if (billing != null) billing.endConnection();
    }

    /** 결제 서비스에 붙은 뒤 할 일을 한다. 못 붙으면 call을 reject한다. */
    private void whenReady(PluginCall call, Runnable task) {
        if (billing.isReady()) { task.run(); return; }
        billing.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() == BillingClient.BillingResponseCode.OK) task.run();
                else call.reject("구글 플레이 결제에 연결할 수 없습니다 (" + r.getResponseCode() + ")");
            }

            @Override
            public void onBillingServiceDisconnected() {
                // 다음 호출 때 다시 붙는다(isReady가 false가 됨)
            }
        });
    }

    private void loadDetails(PluginCall call, Runnable then) {
        if (details != null) { then.run(); return; }
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(
                        QueryProductDetailsParams.Product.newBuilder()
                                .setProductId(PRODUCT_ID)
                                .setProductType(BillingClient.ProductType.INAPP)
                                .build()))
                .build();
        billing.queryProductDetailsAsync(params, (r, result) -> {
            List<ProductDetails> list = result.getProductDetailsList();
            if (r.getResponseCode() == BillingClient.BillingResponseCode.OK && list != null && !list.isEmpty()) {
                details = list.get(0);
                then.run();
            } else {
                call.reject("광고 지우기 상품을 찾을 수 없습니다 (" + r.getResponseCode() + ")");
            }
        });
    }

    @PluginMethod
    public void product(PluginCall call) {
        whenReady(call, () -> loadDetails(call, () -> {
            JSObject ret = new JSObject();
            ProductDetails.OneTimePurchaseOfferDetails offer = details.getOneTimePurchaseOfferDetails();
            ret.put("price", offer != null ? offer.getFormattedPrice() : "");
            call.resolve(ret);
        }));
    }

    @PluginMethod
    public void buy(PluginCall call) {
        if (buyCall != null) { call.reject("결제 창이 이미 열려 있습니다"); return; }
        whenReady(call, () -> loadDetails(call, () -> getActivity().runOnUiThread(() -> {
            BillingFlowParams params = BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(Collections.singletonList(
                            BillingFlowParams.ProductDetailsParams.newBuilder()
                                    .setProductDetails(details)
                                    .build()))
                    .build();
            buyCall = call;
            BillingResult r = billing.launchBillingFlow(getActivity(), params);
            if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                buyCall = null;
                if (r.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                    call.resolve(result(true, false, false));
                } else {
                    call.reject("결제 창을 열 수 없습니다 (" + r.getResponseCode() + ")");
                }
            }
        })));
    }

    @PluginMethod
    public void restore(PluginCall call) {
        whenReady(call, () -> billing.queryPurchasesAsync(
                QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
                (r, purchases) -> {
                    if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                        call.reject("구매 내역을 불러올 수 없습니다 (" + r.getResponseCode() + ")");
                        return;
                    }
                    boolean owned = false;
                    for (Purchase p : purchases) owned |= handle(p);
                    JSObject ret = new JSObject();
                    ret.put("owned", owned);
                    call.resolve(ret);
                }));
    }

    /** 결제 창이 닫혔을 때 구글이 부른다. */
    private void onPurchasesUpdated(BillingResult r, List<Purchase> purchases) {
        PluginCall call = buyCall;
        buyCall = null;
        int code = r.getResponseCode();
        boolean owned = false, pending = false;
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) {
                owned |= handle(p);
                pending |= p.getProducts().contains(PRODUCT_ID)
                        && p.getPurchaseState() == Purchase.PurchaseState.PENDING;
            }
        } else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            owned = true;
        }
        if (call == null) return;
        if (code == BillingClient.BillingResponseCode.OK
                || code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED
                || code == BillingClient.BillingResponseCode.USER_CANCELED) {
            call.resolve(result(owned, pending, code == BillingClient.BillingResponseCode.USER_CANCELED));
        } else {
            call.reject("결제하지 못했습니다 (" + code + ")");
        }
    }

    /**
     * 광고 지우기 구매면 true. 확인(acknowledge)을 안 한 구매는 확인한다 —
     * 3일 안에 확인하지 않으면 구글이 자동으로 환불한다.
     */
    private boolean handle(Purchase p) {
        if (!p.getProducts().contains(PRODUCT_ID)) return false;
        if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED) return false;
        if (!p.isAcknowledged()) {
            billing.acknowledgePurchase(
                    AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),
                    ack -> { /* 실패하면 다음에 앱을 켤 때 restore()에서 다시 확인한다 */ });
        }
        return true;
    }

    private static JSObject result(boolean owned, boolean pending, boolean canceled) {
        JSObject ret = new JSObject();
        ret.put("owned", owned);
        ret.put("pending", pending);
        ret.put("canceled", canceled);
        return ret;
    }
}
