import { Link } from "react-router-dom";
import { Phone, MessageCircle } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { RESTAURANT_PHONE_DISPLAY, RESTAURANT_PHONE_TEL, WHATSAPP_NUMBER } from "@/lib/siteConfig";

const TrackOrder = () => (
  <div className="min-h-screen bg-background">
    <Header />
    <main className="container py-28 max-w-2xl text-center">
      <h1 className="font-display text-3xl font-bold mb-4">Track your order</h1>
      <p className="text-muted-foreground mb-8">
        Online order tracking is not available yet. Call or WhatsApp us with your
        order ID and phone number and we will update you right away during opening hours.
        Delivery within Kishoreganj usually takes 30–45 minutes after confirmation;
        the delivery charge and any minimum order are shown at checkout before you pay.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button asChild><a href={`tel:${RESTAURANT_PHONE_TEL}`}><Phone className="h-4 w-4 mr-2" />{RESTAURANT_PHONE_DISPLAY}</a></Button>
        <Button asChild variant="outline"><a href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4 mr-2" />WhatsApp us</a></Button>
        <Button asChild variant="ghost"><Link to="/menu">Back to menu</Link></Button>
      </div>
    </main>
    <Footer />
  </div>
);
export default TrackOrder;
