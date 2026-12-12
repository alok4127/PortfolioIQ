package io.portfolioiq.api;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
@Controller class Routes {
 @GetMapping({"/overview","/portfolios","/portfolios/{id:[0-9]+}","/holdings","/analytics/performance","/analytics/risk","/allocation","/imports","/market-data","/reports","/settings"}) public String page(){return "forward:/index.html";}
}
