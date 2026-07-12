package com.romeflix.tv.ui.phone.support

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider

/**
 * Minimal [ViewModelProvider.Factory] builder for the app's manual DI
 * (`AppContainer`, no Hilt/kapt per the contract). Lets a screen create its
 * ViewModel with explicit constructor dependencies:
 *
 *     val vm: HomeViewModel = viewModel(factory = viewModelFactory { HomeViewModel(container) })
 */
inline fun <VM : ViewModel> viewModelFactory(crossinline create: () -> VM): ViewModelProvider.Factory =
    object : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = create() as T
    }
