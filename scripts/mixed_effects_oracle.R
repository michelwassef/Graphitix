# Independent R oracle for saturated cell-means Gaussian random-intercept models.
# Input: JSON array of {id, cellCount, observations, contrasts}. Output: JSON.
suppressPackageStartupMessages({
  library(lme4)
  library(pbkrtest)
  library(jsonlite)
})
pins <- c(lme4 = "1.1.37", pbkrtest = "0.5.4", jsonlite = "2.0.0")
actual <- vapply(names(pins), function(p) as.character(packageVersion(p)), character(1))
if (as.character(getRversion()) != "4.4.2" || any(actual != pins)) {
  stop("Mixed-effects oracle requires R 4.4.2 and package versions: ",
       paste(names(pins), pins, collapse = ", "))
}
input <- fromJSON(paste(readLines(file("stdin"), warn = FALSE), collapse = "\n"),
                  simplifyVector = FALSE)
run_case <- function(case) {
  obs <- do.call(rbind, lapply(case$observations, as.data.frame))
  obs$cell <- factor(obs$cell, levels = seq.int(0, case$cellCount - 1))
  obs$subject <- factor(obs$subject)
  fit <- lmer(value ~ 0 + cell + (1 | subject), data = obs, REML = TRUE,
              control = lmerControl(optimizer = "bobyqa",
                optCtrl = list(rhobeg = 0.1, rhoend = 1e-10, maxfun = 100000)))
  if (length(fit@optinfo$conv$lme4$messages) && !isSingular(fit)) {
    stop("Reference fit did not converge: ", case$id)
  }
  result <- list(id = case$id, coefficients = unname(fixef(fit)),
    residualVariance = sigma(fit)^2,
    subjectVariance = as.numeric(VarCorr(fit)$subject),
    covariance = unname(as.matrix(vcov(fit))), boundary = isSingular(fit))
  if (!result$boundary) {
    result$adjustedCovariance <- unname(as.matrix(vcovAdj(fit)))
    test_contrast <- function(L) {
      kr <- KRmodcomp(fit, L)$stats
      estimate <- unname(as.numeric(L %*% fixef(fit)))
      covariance <- unname(L %*% result$adjustedCovariance %*% t(L))
      answer <- list(F = kr$Fstat, dfNumerator = kr$ndf, dfDenominator = kr$ddf,
           fScale = kr$F.scaling, p = kr$p.value,
           estimate = estimate, covariance = covariance)
      if (nrow(L) == 1) {
        se <- sqrt(covariance[1, 1])
        answer$se <- se
        answer$ci95 <- estimate + c(-1, 1) * qt(.975, kr$ddf) * se
        answer$ci90 <- estimate + c(-1, 1) * qt(.95, kr$ddf) * se
      }
      answer
    }
    result$tests <- lapply(case$contrasts, function(rows) test_contrast(do.call(rbind, lapply(rows, unlist))))
    if (case$id %in% c("missing-two-way", "three-groups-missing", "one-way-missing")) {
      G <- case$groups; C <- case$conditions
      ids <- matrix(seq_len(G*C), nrow=G, byrow=TRUE)
      cell <- diag(G*C)
      group <- t(apply(ids, 1, function(i) colMeans(cell[i,,drop=FALSE])))
      condition <- t(apply(ids, 2, function(i) colMeans(cell[i,,drop=FALSE])))
      delta <- function(M) sweep(M[-nrow(M),,drop=FALSE], 2, M[nrow(M),], "-")
      effects <- list(condition=test_contrast(delta(condition)))
      if (G>1) {
        effects$group <- test_contrast(delta(group))
        interaction <- do.call(rbind, lapply(seq_len(G-1), function(g)
          delta(cell[ids[g,],,drop=FALSE]-cell[ids[G,],,drop=FALSE])))
        effects$interaction <- test_contrast(interaction)
      }
      weights <- rbind(cell, if(G>1) group, condition)
      rownames(weights) <- c(paste0("cell:",seq_len(G*C)-1),
        if(G>1) paste0("group:",seq_len(G)-1),paste0("condition:",seq_len(C)-1))
      means <- lapply(seq_len(nrow(weights)), function(i) test_contrast(weights[i,,drop=FALSE]))
      names(means) <- rownames(weights)
      pairs <- function(M, labels, family) {
        if(nrow(M)<2) return(list())
        comb <- combn(nrow(M),2)
        lapply(seq_len(ncol(comb)), function(i) {
          a <- comb[1,i]; b <- comb[2,i]
          c(list(id=paste(labels[a],labels[b],sep="|"),family=family),
            test_contrast(M[a,,drop=FALSE]-M[b,,drop=FALSE]))
        })
      }
      scopes <- list(
        groupsWithinCondition=unlist(lapply(seq_len(C),function(c)
          pairs(cell[ids[,c],,drop=FALSE],paste0("cell:",ids[,c]-1),paste0("condition:",c-1))),recursive=FALSE),
        conditionsWithinGroup=unlist(lapply(seq_len(G),function(g)
          pairs(cell[ids[g,],,drop=FALSE],paste0("cell:",ids[g,]-1),paste0("group:",g-1))),recursive=FALSE),
        groupMarginals=pairs(group,paste0("group:",seq_len(G)-1),"group-marginals"),
        conditionMarginals=pairs(condition,paste0("condition:",seq_len(C)-1),"condition-marginals"),
        cellMeans=pairs(cell,paste0("cell:",seq_len(G*C)-1),"all-cells")
      )
      scopes$simpleEffects <- c(scopes$groupsWithinCondition, scopes$conditionsWithinGroup)
      scopes <- lapply(scopes,function(rows) {
        if(!length(rows)) return(rows)
        for(mode in c("global","within-scope")) {
          keys <- if(mode=="global") rep("global",length(rows)) else vapply(rows,function(x)x$family,"")
          for(key in unique(keys)) {
            idx <- which(keys==key); n <- length(idx)
            probs <- vapply(rows[idx],function(x)x$p,0.0)
            holm <- p.adjust(probs,"holm"); bonf <- p.adjust(probs,"bonferroni")
            for(j in seq_along(idx)) {
              i <- idx[j]; row <- rows[[i]]
              rows[[i]][[mode]] <- list(size=n,holm=holm[j],bonferroni=bonf[j],
                bonfCI95=row$estimate+c(-1,1)*qt(1-.025/n,row$dfDenominator)*row$se)
            }
          }
        }
        rows
      })
      result$grouped <- list(effects=effects,means=means,scopes=scopes)
    }
  }
  result
}
result <- lapply(input, run_case)
cat(toJSON(list(runtime = c(R = as.character(getRversion()), actual), cases = result),
           auto_unbox = TRUE, digits = 16, na = "null"))

