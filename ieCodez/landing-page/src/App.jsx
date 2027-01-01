import React from 'react';

const Navbar = () => (
  <nav class="flex items-center justify-between px-6 py-4 max-w-7xl mx-auto">
    <div class="text-2xl font-bold text-indigo-600">NexusAI</div>
    <div class="hidden md:flex space-x-8 font-medium text-slate-600">
      <a href="#features" class="hover:text-indigo-600 transition">Features</a>
      <a href="#pricing" class="hover:text-indigo-600 transition">Pricing</a>
      <a href="#testimonials" class="hover:text-indigo-600 transition">Testimonials</a>
    </div>
    <button class="bg-indigo-600 text-white px-5 py-2 rounded-lg font-semibold hover:bg-indigo-700 transition">
      Get Started
    </button>
  </nav>
);

const Hero = () => (
  <section class="px-6 py-20 max-w-7xl mx-auto text-center">
    <h1 class="text-5xl md:text-7xl font-extrabold text-slate-900 mb-6 tracking-tight">
      Work smarter, <span class="text-indigo-600">not harder.</span>
    </h1>
    <p class="text-lg md:text-xl text-slate-600 mb-10 max-w-2xl mx-auto leading-relaxed">
      The all-in-one AI workspace that organizes your thoughts, automates your workflow,
      and boosts your team's productivity by 40%.
    </p>
    <div class="flex flex-col sm:flex-row justify-center gap-4">
      <button class="bg-indigo-600 text-white px-8 py-4 rounded-xl font-bold text-lg hover:bg-indigo-700 transition shadow-lg shadow-indigo-200">
        Start Your Free Trial
      </button>
      <button class="bg-white text-slate-700 border border-slate-200 px-8 py-4 rounded-xl font-bold text-lg hover:bg-slate-50 transition">
        View Demo
      </button>
    </div>
  </section>
);

const Features = () => (
  <section id="features" class="px-6 py-20 bg-white">
    <div class="max-w-7xl mx-auto">
      <div class="text-center mb-16">
        <h2 class="text-3xl md:text-4xl font-bold text-slate-900 mb-4">Everything you need to scale</h2>
        <p class="text-slate-600 max-w-2xl mx-auto">Powerful tools designed to help you focus on what matters most.</p>
      </div>
      <div class="grid md:grid-cols-3 gap-8">
        {[
          { title: 'AI-Driven Insights', desc: 'Automatically analyze data and get actionable recommendations in seconds.', icon: '📈' },
          { title: 'Seamless Integration', desc: 'Connect with Slack, GitHub, and Notion without writing a single line of code.', icon: '🔌' },
          { title: 'Enterprise Security', desc: 'Bank-grade encryption and compliance to keep your company data safe.', icon: '🛡️' },
        ].map((f, i) => (
          <div key={i} class="p-8 rounded-2xl border border-slate-100 hover:border-indigo-200 hover:shadow-xl transition bg-slate-50">
            <div class="text-4xl mb-4">{f.icon}</div>
            <h3 class="text-xl font-bold text-slate-900 mb-2">{f.title}</h3>
            <p class="text-slate-600 leading-relaxed">{f.desc}</p>
          </div>
        ))}
      </div>
    </div>
  </section>
);

const Pricing = () => (
  <section id="pricing" class="px-6 py-20 max-w-7xl mx-auto">
    <div class="text-center mb-16">
      <h2 class="text-3xl md:text-4xl font-bold text-slate-900 mb-4">Simple, transparent pricing</h2>
      <p class="text-slate-600">Choose the plan that fits your needs.</p>
    </div>
    <div class="grid md:grid-cols-3 gap-8">
      {[
        { plan: 'Starter', price: '$0', features: ['3 Projects', 'Basic AI', 'Community Support'], highlight: false },
        { plan: 'Professional', price: '$29', features: ['Unlimited Projects', 'Advanced AI', 'Priority Support', 'Custom Domains'], highlight: true },
        { plan: 'Enterprise', price: 'Custom', features: ['Unlimited Everything', 'Dedicated Manager', 'SLA Guarantee', 'SSO/SAML'], highlight: false },
      ].map((p, i) => (
        <div key={i} class={`p-8 rounded-2xl border ${p.highlight ? 'border-indigo-600 shadow-2xl scale-105 relative' : 'border-slate-200'} bg-white`}>
          {p.highlight && <span class="absolute -top-4 left-1/2 -translate-x-1/2 bg-indigo-600 text-white px-3 py-1 rounded-full text-xs font-bold uppercase">Most Popular</span>}
          <h3 class="text-lg font-semibold text-slate-600 mb-2">{p.plan}</h3>
          <div class="text-4xl font-bold text-slate-900 mb-6">{p.price}<span class="text-lg font-normal text-slate-500">{p.price !== 'Custom' && '/mo'}</span></div>
          <ul class="space-y-4 mb-8">
            {p.features.map((feat, j) => (
              <li key={j} class="flex items-center text-slate-600">
                <span class="text-green-500 mr-2">✓</span> {feat}
              </li>
            ))}
          </ul>
          <button class={`w-full py-3 rounded-lg font-bold transition ${p.highlight ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
            Get Started
          </button>
        </div>
      ))}
    </div>
  </section>
);

const Footer = () => (
  <footer class="bg-slate-900 text-slate-400 py-12 px-6">
    <div class="max-w-7xl mx-auto grid md:grid-cols-4 gap-8">
      <div class="col-span-2">
        <div class="text-2xl font-bold text-white mb-4">NexusAI</div>
        <p class="max-w-xs">Building the future of productivity with artificial intelligence.</p>
      </div>
      <div>
        <h4 class="text-white font-bold mb-4">Product</h4>
        <ul class="space-y-2">
          <li><a href="#" class="hover:text-white transition">Features</a></li>
          <li><a href="#" class="hover:text-white transition">Pricing</a></li>
          <li><a href="#" class="hover:text-white transition">Roadmap</a></li>
        </ul>
      </div>
      <div>
        <h4 class="text-white font-bold mb-4">Company</h4>
        <ul class="space-y-2">
          <li><a href="#" class="hover:text-white transition">About</a></li>
          <li><a href="#" class="hover:text-white transition">Careers</a></li>
          <li><a href="#" class="hover:text-white transition">Contact</a></li>
        </ul>
      </div>
    </div>
    <div class="max-w-7xl mx-auto mt-12 pt-8 border-t border-slate-800 text-center text-sm">
      © {new Date().getFullYear()} NexusAI Inc. All rights reserved.
    </div>
  </footer>
);

export default function App() {
  return (
    <div class="min-h-screen flex flex-col">
      <Navbar />
      <Hero />
      <Features />
      <Pricing />
      <Footer />
    </div>
  );
}
