import { useRef, useState } from "react";
import { RESTAURANT_PHONE_DISPLAY, RESTAURANT_PHONE_TEL } from "@/lib/siteConfig";
import { motion, useInView } from "framer-motion";
import { Calendar, Clock, Users, Phone, User, Mail, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { dhakaDateString, dhakaTimeString, validateReservation } from "@/lib/publicFrontend";

const Reservation = () => {
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: "-100px" });
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    date: "",
    time: "",
    guests: "",
    special_requests: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const validationError = validateReservation(formData);
    if (validationError) {
      setFormError(validationError);
      toast({
        title: "Validation Error",
        description: validationError,
        variant: "destructive",
      });
      return;
    }
    setFormError(null);

    setIsSubmitting(true);

    try {
      const guestsValue = parseInt(formData.guests, 10);
      
      const { error } = await supabase.from("reservations").insert({
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        email: formData.email.trim(),
        date: formData.date,
        time: formData.time,
        guests: guestsValue,
        special_requests: formData.special_requests.trim() || null,
        status: "pending",
      });

      if (error) throw error;

      toast({
        title: "Reservation Request Sent!",
        description: "We'll confirm your booking shortly via phone or email.",
      });
      setFormData({ name: "", phone: "", email: "", date: "", time: "", guests: "", special_requests: "" });
    } catch (error) {
      console.error("Reservation error:", error);
      toast({
        title: "Something went wrong",
        description: "Please try again or call us directly.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  // Restaurant timezone, not the visitor's (UTC date was wrong near midnight)
  const today = dhakaDateString();
  const maxDate = dhakaDateString(new Date(Date.now() + 60 * 24 * 60 * 60 * 1000));
  const minTime = formData.date === today ? dhakaTimeString() : undefined;

  return (
    <section id="reservation" className="scroll-mt-24 py-16 md:py-24 sm:scroll-mt-28 bg-primary relative overflow-hidden" ref={ref}>
      {/* Decorative Elements */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute top-0 left-0 w-96 h-96 bg-secondary/10 rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute bottom-0 right-0 w-96 h-96 bg-secondary/10 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />
      </div>

      <div className="container relative z-10">
        <div className="grid min-w-0 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          {/* Content Side */}
          <motion.div
            initial={{ opacity: 0, x: -50 }}
            animate={isInView ? { opacity: 1, x: 0 } : {}}
            transition={{ duration: 0.8 }}
          >
            <span className="inline-block px-4 py-1.5 rounded-full bg-secondary/20 text-primary-foreground text-sm font-medium mb-4">
              Reserve Your Spot
            </span>
            <h2 className="font-display text-4xl md:text-5xl font-bold text-primary-foreground mb-6">
              Book Your <span className="text-secondary">Perfect Table</span>
            </h2>
            <p className="text-primary-foreground/80 text-lg leading-relaxed mb-8">
              Whether it's a romantic dinner, family celebration, or casual gathering with friends, 
              we're ready to make your dining experience unforgettable. Reserve your table today 
              and let us take care of the rest.
            </p>

            {/* Features */}
            <div className="grid sm:grid-cols-2 gap-6">
              {[
                { icon: Calendar, title: "Flexible Booking", desc: "Reserve up to 30 days in advance" },
                { icon: Users, title: "Any Party Size", desc: "From intimate dinners to large groups" },
                { icon: Clock, title: "Quick Confirmation", desc: "Confirmed as soon as possible in opening hours" },
                { icon: Phone, title: "Phone Support", desc: "Call us during opening hours" },
              ].map((feature) => (
                <div key={feature.title} className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-secondary/20 flex items-center justify-center flex-shrink-0">
                    <feature.icon className="h-5 w-5 text-secondary" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-primary-foreground">{feature.title}</h3>
                    <p className="text-sm text-primary-foreground/70">{feature.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          {/* Form Side */}
          <motion.div
            initial={{ opacity: 0, x: 50 }}
            animate={isInView ? { opacity: 1, x: 0 } : {}}
            transition={{ duration: 0.8 }}
          >
            <form 
              onSubmit={handleSubmit}
              className="min-w-0 bg-card rounded-2xl p-5 sm:p-8 shadow-elegant-lg"
            >
              <h3 className="font-display text-2xl font-semibold text-foreground mb-6">
                Make a Reservation
              </h3>
              
              <div className="grid min-w-0 gap-4">
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="reservation-name" className="block text-sm font-medium text-foreground">Your name</label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    <Input id="reservation-name" type="text" name="name" autoComplete="name" placeholder="Your Name" value={formData.name} onChange={handleChange} required maxLength={100} className="pl-10 h-12" />
                  </div>
                </div>
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <label htmlFor="reservation-phone" className="block text-sm font-medium text-foreground">Phone number</label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      <Input id="reservation-phone" type="tel" name="phone" autoComplete="tel" placeholder="01712345678" inputMode="tel" value={formData.phone} onChange={handleChange} required maxLength={20} className="pl-10 h-12" />
                    </div>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <label htmlFor="reservation-email" className="block text-sm font-medium text-foreground">Email address</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      <Input id="reservation-email" type="email" name="email" autoComplete="email" placeholder="Email Address" value={formData.email} onChange={handleChange} required maxLength={255} className="pl-10 h-12" />
                    </div>
                  </div>
                </div>
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <label htmlFor="reservation-date" className="block text-sm font-medium text-foreground">Date</label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      <Input id="reservation-date" type="date" name="date" value={formData.date} onChange={handleChange} required min={today} max={maxDate} className="min-w-0 pl-10 pr-2 h-12" />
                    </div>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <label htmlFor="reservation-time" className="block text-sm font-medium text-foreground">Time</label>
                    <div className="relative">
                      <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      <Input id="reservation-time" type="time" name="time" value={formData.time} onChange={handleChange} required min={minTime} className="min-w-0 pl-10 pr-2 h-12" />
                    </div>
                  </div>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="reservation-guests" className="block text-sm font-medium text-foreground">Number of guests</label>
                  <div className="relative">
                    <Users className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    <select id="reservation-guests" name="guests" value={formData.guests} onChange={handleChange} required className="w-full min-w-0 h-12 pl-10 pr-4 rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring">
                      <option value="">Select guests</option>
                      {Array.from({ length: 20 }, (_, i) => i + 1).map((num) => (
                        <option key={num} value={num}>{num} {num === 1 ? 'Guest' : 'Guests'}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="reservation-requests" className="block text-sm font-medium text-foreground">Special requests <span className="font-normal text-muted-foreground">(optional)</span></label>
                  <div className="relative">
                    <MessageSquare className="absolute left-3 top-3 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    <Textarea id="reservation-requests" name="special_requests" placeholder="Anything we should know?" value={formData.special_requests} onChange={handleChange} maxLength={500} className="pl-10 min-h-[80px] resize-none" />
                  </div>
                </div>

                {formError && (
                  <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {formError}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Party larger than 20? Please call us so we can arrange seating.
                </p>

                {/* Submit Button */}
                <Button 
                  type="submit" 
                  size="lg" 
                  disabled={isSubmitting}
                  className="w-full bg-gradient-gold hover:opacity-90 text-primary font-semibold h-12 text-lg mt-2"
                >
                  {isSubmitting ? "Submitting..." : "Reserve Now"}
                </Button>

                <p className="text-center text-sm text-muted-foreground">
                  Or call us directly at{" "}
                  <a href={`tel:${RESTAURANT_PHONE_TEL}`} className="inline-flex min-h-11 items-center text-gold-text font-semibold hover:underline">
                    {RESTAURANT_PHONE_DISPLAY}
                  </a>
                </p>
              </div>
            </form>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

export default Reservation;
